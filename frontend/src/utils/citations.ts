import type { ResultReferenceItem } from '../api/types';
import { shortSha } from './format';

export interface ParsedCitationLocation {
  filePath: string | null;
  fileName: string;
  page: number | null;
  lineStart: number | null;
  lineEnd: number | null;
  evidenceId: string | null;
  locationLabel: string | null;
  displayHeader: string;
}

export function answerText(summary: string): string {
  return summary.trim() === 'No grounded claims found for the query.' ? '' : summary;
}

const INTERNAL_STAGING_FILENAMES = new Set([
  'document.pdf',
  'document.md',
  'document.markdown',
  'document.docx',
  'document.txt',
  'document.html',
  'document.htm',
  'web-page.html',
]);

function basename(path: string): string {
  const normalized = path.replace(/\\/g, '/').trim();
  const parts = normalized.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : normalized;
}

/**
 * Return true when `path` is a bare single-file staging name generated internally by KnowledgeWeaver
 * (e.g. `document.pdf`, `document.md`, `web-page.html`), NOT a repository path like `docs/document.pdf`.
 */
export function isInternalStagingPath(path: string | null | undefined): boolean {
  if (!path) {
    return false;
  }
  const normalized = path.replace(/\\/g, '/').trim();
  if (!normalized || normalized.includes('/')) {
    return false;
  }
  return INTERNAL_STAGING_FILENAMES.has(normalized.toLowerCase());
}

/**
 * Format a file path for user-facing display, replacing KW internal staging placeholders with
 * the user-recognizable resource display name while keeping real repository paths intact.
 */
export function formatReadableFilePath(
  path: string | null | undefined,
  fallbackName: string
): string {
  const fallback = fallbackName.trim() || '来源文档';
  const normalized = (path ?? '').trim();
  if (!normalized || normalized.toLowerCase() === 'source' || isInternalStagingPath(normalized)) {
    return fallback;
  }
  return normalized;
}

export function extractEvidenceIdFromOpaqueRef(opaqueRef?: string | null): string | null {
  if (!opaqueRef) {
    return null;
  }
  const match = opaqueRef.trim().match(/^kw:evidence:[^:]*:(.+)$/);
  return match && match[1] ? match[1].trim() : null;
}

export function parseCitationLocation(ref: ResultReferenceItem): ParsedCitationLocation {
  const rawHint = (ref.locatorHint ?? '').trim();
  // Strip trailing historical tags like " @abc1234", "@abc1234", or " (rev:12345678)"
  const cleanedHint = rawHint
    .replace(/\s*@[0-9a-fA-F]{6,40}$/, '')
    .replace(/\s*\(rev:[^)]+\)$/, '')
    .trim();

  let filePath: string | null = null;
  let page: number | null = null;
  let lineStart: number | null = null;
  let lineEnd: number | null = null;

  if (cleanedHint) {
    const pageMatch = cleanedHint.match(/^(.*?)(?:#|\s+)?(?:page=|p\.?\s*)(\d+)$/i);
    const lineMatch = cleanedHint.match(/^(.*?)#L(\d+)(?:-L?(\d+))?$/i);
    if (pageMatch) {
      filePath = pageMatch[1]?.trim() || null;
      const p = Number.parseInt(pageMatch[2]!, 10);
      if (Number.isFinite(p) && p > 0) {
        page = p;
      }
    } else if (lineMatch) {
      filePath = lineMatch[1]?.trim() || null;
      const start = Number.parseInt(lineMatch[2]!, 10);
      const end = lineMatch[3] ? Number.parseInt(lineMatch[3], 10) : start;
      if (Number.isFinite(start) && start > 0) {
        lineStart = start;
        lineEnd = Number.isFinite(end) && end >= start ? end : start;
      }
    } else {
      const zhPageMatch = cleanedHint.match(/第\s*(\d+)\s*页/);
      if (zhPageMatch) {
        const p = Number.parseInt(zhPageMatch[1]!, 10);
        if (Number.isFinite(p) && p > 0) {
          page = p;
        }
      } else if (!cleanedHint.includes(' ') && cleanedHint.includes('.')) {
        filePath = cleanedHint;
      }
    }
  }

  const labelFallback = ref.displayLabel.trim() || '来源文档';
  const locatorName = filePath && filePath.toLowerCase() !== 'source' ? basename(filePath) : null;
  const fileName = locatorName && !isInternalStagingPath(filePath) ? locatorName : labelFallback;

  let locationLabel: string | null = null;
  if (page !== null) {
    locationLabel = `第 ${page} 页`;
  } else if (lineStart !== null) {
    locationLabel =
      lineEnd !== null && lineEnd !== lineStart
        ? `第 ${lineStart}–${lineEnd} 行`
        : `第 ${lineStart} 行`;
  } else if (cleanedHint && cleanedHint !== fileName && cleanedHint !== filePath) {
    locationLabel = cleanedHint;
  }

  const headerParts: string[] = [fileName];
  if (ref.isHistorical) {
    headerParts.push(ref.commitSha ? `历史版本 @${shortSha(ref.commitSha, 7)}` : '历史版本');
  } else if (ref.commitSha) {
    headerParts.push(`@${shortSha(ref.commitSha, 7)}`);
  }
  if (locationLabel) {
    headerParts.push(locationLabel);
  }

  return {
    filePath: filePath && filePath.toLowerCase() !== 'source' ? filePath : null,
    fileName,
    page,
    lineStart,
    lineEnd,
    evidenceId: extractEvidenceIdFromOpaqueRef(ref.opaqueRef),
    locationLabel,
    displayHeader: headerParts.join(' · '),
  };
}

export function buildCitationJumpUrl(spaceId: string, ref: ResultReferenceItem): string | null {
  if (!ref.knowledgeBaseId || !ref.resourceId) {
    return null;
  }
  const parsed = parseCitationLocation(ref);
  const qs = new URLSearchParams();
  qs.set('tab', 'content');
  if (ref.sourceRevisionId) {
    qs.set('revisionId', ref.sourceRevisionId);
  }
  if (ref.resourceVersionId) {
    qs.set('versionId', ref.resourceVersionId);
  }
  if (ref.isHistorical) {
    qs.set('historical', '1');
  }
  if (parsed.filePath) {
    qs.set('path', parsed.filePath);
  }
  if (parsed.page !== null) {
    qs.set('page', String(parsed.page));
  }
  if (parsed.lineStart !== null) {
    qs.set('lineStart', String(parsed.lineStart));
  }
  if (parsed.lineEnd !== null) {
    qs.set('lineEnd', String(parsed.lineEnd));
  }
  if (parsed.evidenceId) {
    qs.set('evidenceId', parsed.evidenceId);
  }
  return `/spaces/${spaceId}/knowledge-bases/${ref.knowledgeBaseId}/resources/${ref.resourceId}?${qs.toString()}`;
}
