import type { KnowledgeBase } from '../api/types';

export const MAX_TASK_KNOWLEDGE_BASES = 20;

export interface KbReadinessSummary {
  searchable: number;
  indexing: number;
  pendingSync: number;
  failed: number;
  bookmark: number;
  archived: number;
  total: number;
}

export function getKbReadiness(kb: KnowledgeBase): KbReadinessSummary {
  const hasBreakdown =
    typeof kb.searchableResourceCount === 'number' ||
    typeof kb.indexingResourceCount === 'number' ||
    typeof kb.failedResourceCount === 'number' ||
    typeof kb.bookmarkResourceCount === 'number' ||
    typeof kb.archivedResourceCount === 'number';
  if (!hasBreakdown) {
    return {
      searchable: kb.resourceCount,
      indexing: 0,
      pendingSync: 0,
      failed: 0,
      bookmark: 0,
      archived: 0,
      total: kb.resourceCount,
    };
  }
  const searchable = kb.searchableResourceCount ?? 0;
  const indexing = kb.indexingResourceCount ?? 0;
  const failed = kb.failedResourceCount ?? 0;
  const bookmark = kb.bookmarkResourceCount ?? 0;
  const archived = kb.archivedResourceCount ?? 0;
  const pendingSync = Math.max(
    0,
    kb.resourceCount - searchable - indexing - failed - bookmark - archived
  );
  return {
    searchable,
    indexing,
    pendingSync,
    failed,
    bookmark,
    archived,
    total: kb.resourceCount,
  };
}

export function formatKbReadinessBadge(kb: KnowledgeBase): string {
  const r = getKbReadiness(kb);
  if (r.searchable > 0) {
    if (r.indexing > 0) {
      return `${r.searchable} 份可提问 · ${r.indexing} 份索引中`;
    }
    if (r.pendingSync > 0) {
      return `${r.searchable} 份可提问 · ${r.pendingSync} 份待同步`;
    }
    if (r.failed > 0) {
      return `${r.searchable} 份可提问 · ${r.failed} 份失败`;
    }
    return `${r.searchable} 份可提问`;
  }
  if (r.indexing > 0) {
    return `${r.indexing} 份索引中`;
  }
  if (r.pendingSync > 0) {
    return `${r.pendingSync} 份待同步`;
  }
  if (r.failed > 0) {
    return `${r.failed} 份索引失败`;
  }
  if (r.bookmark > 0) {
    return `仅 ${r.bookmark} 个链接`;
  }
  if (r.archived > 0) {
    return '资料均已归档';
  }
  return '暂无资料';
}

export function pickDefaultKbIds(activeKbs: KnowledgeBase[]): string[] {
  if (activeKbs.length <= MAX_TASK_KNOWLEDGE_BASES) {
    return activeKbs.map((kb) => kb.id);
  }
  const searchableFirst = [
    ...activeKbs.filter((kb) => getKbReadiness(kb).searchable > 0),
    ...activeKbs.filter((kb) => getKbReadiness(kb).searchable === 0),
  ];
  return searchableFirst.slice(0, MAX_TASK_KNOWLEDGE_BASES).map((kb) => kb.id);
}

interface ScopeOptions {
  active: KnowledgeBase[];
  explicit?: string[];
  error?: string | null;
  saved?: string[] | null;
  previous?: string[];
  manual?: string[] | null;
}

/** Explicit links are all-or-nothing. Only a deliberate user selection can override one. */
export function resolveKbScope({ active, explicit, error, saved, previous, manual }: ScopeOptions) {
  const valid = new Set(active.map((kb) => kb.id));
  const eligible = (ids: string[]) =>
    [...new Set(ids)].filter((id) => valid.has(id)).slice(0, MAX_TASK_KNOWLEDGE_BASES);

  if (manual != null) return { ids: eligible(manual), blocked: false };
  if (error) return { ids: [], blocked: true };
  if (explicit?.length) {
    const ids = eligible(explicit);
    return ids.length === explicit.length
      ? { ids, blocked: false }
      : { ids: [], blocked: true };
  }
  // An archived selection must not silently expand into unrelated knowledge bases.
  if (saved?.length) return { ids: eligible(saved), blocked: false };
  if (previous?.length) return { ids: eligible(previous), blocked: false };
  return { ids: pickDefaultKbIds(active), blocked: false };
}

const sessionScopeMemory = new Map<string, string[]>();

export function buildSessionScopeStorageKey(
  storageIdentity: string,
  spaceId: string,
  sessionId?: string | null
): string | null {
  return sessionId ? `ks:session-kb-scope:${storageIdentity}:${spaceId}:${sessionId}` : null;
}

export function readSessionScope(storageKey: string | null): string[] | null {
  if (!storageKey) {
    return null;
  }
  const fallback = sessionScopeMemory.get(storageKey);
  if (fallback) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export function writeSessionScope(storageKey: string | null, kbIds: string[]): void {
  if (!storageKey) {
    return;
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(kbIds));
    sessionScopeMemory.delete(storageKey);
  } catch {
    sessionScopeMemory.set(storageKey, kbIds);
  }
}
