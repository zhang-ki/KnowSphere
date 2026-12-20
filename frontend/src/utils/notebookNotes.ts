import type { ResultReferenceItem, TaskResultStatusDetail, TaskStatus } from '../api/types';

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

const notesMemory = new Map<string, NotebookNote[]>();
const studioMemory = new Map<string, StudioArtifact[]>();

export function buildNotebookNotesKey(storageIdentity: string, spaceId: string, sessionId: string): string {
  return `ks:notebook-notes:${storageIdentity}:${spaceId}:${sessionId}`;
}

export function buildStudioArtifactsKey(storageIdentity: string, spaceId: string, sessionId: string): string {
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

export function readNotebookNotes(storageKey: string): NotebookNote[] {
  const cached = notesMemory.get(storageKey);
  if (cached) {
    return cached;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isNotebookNote);
    }
  } catch {
    return [];
  }
  return [];
}

export function writeNotebookNotes(storageKey: string, notes: NotebookNote[]): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(notes));
    notesMemory.delete(storageKey);
  } catch {
    notesMemory.set(storageKey, notes);
  }
}

export function readStudioArtifacts(storageKey: string): StudioArtifact[] {
  const cached = studioMemory.get(storageKey);
  if (cached) {
    return cached;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isStudioArtifact);
    }
  } catch {
    return [];
  }
  return [];
}

export function writeStudioArtifacts(storageKey: string, artifacts: StudioArtifact[]): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(artifacts));
    studioMemory.delete(storageKey);
  } catch {
    studioMemory.set(storageKey, artifacts);
  }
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
      const hint = cite.locatorHint ? `（${cite.locatorHint}）` : '';
      lines.push(`- ${cite.displayLabel}${hint}`);
    }
  }
  lines.push('');
  return lines.join('\n');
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
