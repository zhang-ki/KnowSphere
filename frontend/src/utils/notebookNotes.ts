import type { ResultReferenceItem, TaskResultStatusDetail, TaskStatus } from '../api/types';
import { isInternalStagingPath } from './citations';

export type NotebookNoteSourceType = 'ANSWER' | 'STUDIO' | 'MANUAL';

export interface NotebookNoteCitation {
  id: string;
  displayLabel: string;
  locatorHint?: string | null;
  knowledgeBaseId?: string | null;
  resourceId?: string | null;
}

export interface NotebookNote {
  id: string;
  title: string;
  content: string;
  sourceType: NotebookNoteSourceType;
  sourceTaskId?: string | null;
  sourceQuestion?: string | null;
  citations: NotebookNoteCitation[];
  createdAt: string;
  updatedAt: string;
}

export type StudioArtifactKind =
  | 'study-guide'
  | 'briefing'
  | 'faq'
  | 'conflict-check'
  | 'mind-map';

export interface StudioArtifact {
  id: string;
  kind: StudioArtifactKind;
  title: string;
  taskId: string;
  idempotencyKey?: string;
  unsavedToLocal?: boolean;
  operation: 'QNA' | 'INVESTIGATION';
  knowledgeBaseIds: string[];
  status: TaskStatus;
  statusDetail?: TaskResultStatusDetail | null;
  summary: string;
  unansweredItems: string[];
  references: ResultReferenceItem[];
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export function buildNotebookNotesKey(storageIdentity: string, spaceId: string, sessionId: string): string {
  if (!storageIdentity) return '';
  return `ks:notebook-notes:${storageIdentity}:${spaceId}:${sessionId}`;
}

export function buildStudioArtifactsKey(storageIdentity: string, spaceId: string, sessionId: string): string {
  if (!storageIdentity) return '';
  return `ks:notebook-studio:${storageIdentity}:${spaceId}:${sessionId}`;
}

export function createClientItemId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isNotebookNote(value: unknown): value is NotebookNote {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.content === 'string' &&
    typeof obj.createdAt === 'string' &&
    typeof obj.updatedAt === 'string' &&
    Array.isArray(obj.citations)
  );
}

function isStudioArtifact(value: unknown): value is StudioArtifact {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.kind === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.taskId === 'string' &&
    typeof obj.status === 'string' &&
    typeof obj.summary === 'string' &&
    Array.isArray(obj.knowledgeBaseIds) &&
    Array.isArray(obj.references)
  );
}

function readCollection<T>(key: string, valid: (item: unknown) => item is T): T[] {
  const data = window.localStorage.getItem(key);
  if (data === null) return [];
  const parsed: unknown = JSON.parse(data);
  if (!Array.isArray(parsed) || !parsed.every(valid)) throw new Error('无法读取本机数据');
  return parsed;
}

export function readNotebookNotes(key: string) {
  return readCollection(key, isNotebookNote);
}

export function readStudioArtifacts(key: string) {
  return readCollection(key, isStudioArtifact);
}

export class StaleCollectionMutation extends Error {}

// Always re-read inside the cross-tab lock. A failed or stale write never replaces the last good value.
export async function mutateCollection<T>(
  key: string,
  read: (key: string) => T[],
  change: (items: T[]) => T[],
  options?: { shouldCommit?: () => boolean }
): Promise<T[]> {
  if (!key || (options?.shouldCommit && !options.shouldCommit())) {
    throw new StaleCollectionMutation();
  }
  const commit = () => {
    if (options?.shouldCommit && !options.shouldCommit()) {
      throw new StaleCollectionMutation();
    }
    const next = change(read(key));
    if (options?.shouldCommit && !options.shouldCommit()) {
      throw new StaleCollectionMutation();
    }
    window.localStorage.setItem(key, JSON.stringify(next));
    return next;
  };
  return navigator.locks ? navigator.locks.request(key, commit) : commit();
}

export class NoteConflict extends Error {}

export function replaceNote(items: NotebookNote[], expected: NotebookNote, next?: NotebookNote) {
  const current = items.find(n => n.id === expected.id);
  if (!current || JSON.stringify(current) !== JSON.stringify(expected)) throw new NoteConflict();
  return next ? items.map(n => n.id === expected.id ? next : n) : items.filter(n => n.id !== expected.id);
}

export function toNoteCitations(references: readonly ResultReferenceItem[]): NotebookNoteCitation[] {
  return references.map((ref) => ({
    id: ref.id,
    displayLabel: ref.displayLabel,
    locatorHint: ref.locatorHint,
    knowledgeBaseId: ref.knowledgeBaseId,
    resourceId: ref.resourceId,
  }));
}

export function buildNoteMarkdownExport(note: NotebookNote): string {
  const lines: string[] = [`# ${note.title.trim() || '未命名笔记'}`, ''];
  if (note.sourceQuestion) {
    lines.push(`> 来源问题：${note.sourceQuestion}`, '');
  }
  lines.push(note.content.trim());
  if (note.citations.length > 0) {
    lines.push('', '## 参考来源', '');
    for (const cite of note.citations) {
      const cleanedHint = formatNoteCitationHint(cite.locatorHint);
      const hint = cleanedHint ? `（${cleanedHint}）` : '';
      lines.push(`- ${cite.displayLabel}${hint}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function formatNoteCitationHint(locatorHint?: string | null): string | null {
  const raw = (locatorHint ?? '').trim();
  if (!raw) return null;
  const pageMatch = raw.match(/^(.*?)(?:#|\s+)?(?:page=|p\.?\s*)(\d+)$/i);
  if (pageMatch && isInternalStagingPath(pageMatch[1])) {
    return `第 ${pageMatch[2]} 页`;
  }
  const lineMatch = raw.match(/^(.*?)#L(\d+)(?:-L?(\d+))?$/i);
  if (lineMatch && isInternalStagingPath(lineMatch[1])) {
    const end = lineMatch[3] && lineMatch[3] !== lineMatch[2] ? `–${lineMatch[3]}` : '';
    return `第 ${lineMatch[2]}${end} 行`;
  }
  return isInternalStagingPath(raw) ? null : raw;
}

export function sanitizeNoteFileName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${cleaned || 'knowsphere-note'}.md`;
}
