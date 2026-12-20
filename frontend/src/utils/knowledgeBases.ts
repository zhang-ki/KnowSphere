import { loadPagedOptions } from './pagedOptions';
import { MAX_TASK_KNOWLEDGE_BASES } from './kbScope';
import { isAbortError, toPlatformApiError } from '../api/errors';
import type { PlatformApi } from '../api/platformApi';
import type { KnowledgeBase, KnowledgeBaseStatus } from '../api/types';

export interface ExplicitKbParamResult {
  hasExplicitParam: boolean;
  kbIds: string[];
  invalidParamError: string | null;
  queryString: string;
}

export function parseExplicitKbParams(
  searchParams: URLSearchParams,
  maxSelection = MAX_TASK_KNOWLEDGE_BASES
): ExplicitKbParamResult {
  const rawValues = searchParams.getAll('kbId');
  if (rawValues.length === 0) {
    return {
      hasExplicitParam: false,
      kbIds: [],
      invalidParamError: null,
      queryString: '',
    };
  }

  const forwardParams = new URLSearchParams();
  for (const raw of rawValues) {
    forwardParams.append('kbId', raw);
  }
  const queryString = `?${forwardParams.toString()}`;

  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (!trimmed) {
      return {
        hasExplicitParam: true,
        kbIds: [],
        invalidParamError:
          '链接中的知识库参数（kbId）为空或格式无效，已阻止扩大检索范围，请手动选择可用知识库。',
        queryString,
      };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      uniqueIds.push(trimmed);
    }
  }

  if (uniqueIds.length > maxSelection) {
    return {
      hasExplicitParam: true,
      kbIds: [],
      invalidParamError: `链接中指定了 ${uniqueIds.length} 个知识库，超过单次上限（最多 ${maxSelection} 个），已阻止提交，请手动选择可用知识库。`,
      queryString,
    };
  }

  return {
    hasExplicitParam: true,
    kbIds: uniqueIds,
    invalidParamError: null,
    queryString,
  };
}

export interface LoadSpaceKnowledgeBasesOptions {
  status?: KnowledgeBaseStatus;
  explicitKbIds?: string[];
  explicitParamError?: string | null;
  pageSize?: number;
  maxPages?: number;
}

export interface LoadedSpaceKnowledgeBases {
  items: KnowledgeBase[];
  total: number;
  complete: boolean;
  explicitScopeError: string | null;
}

const DEFAULT_KB_PAGE_SIZE = 100;

interface ExplicitLookupResult {
  kbId: string;
  kb: KnowledgeBase | null;
  statusCode: number | null;
}

export async function loadAllSpaceKnowledgeBases(
  api: PlatformApi,
  spaceId: string,
  signal: AbortSignal,
  options: LoadSpaceKnowledgeBasesOptions = {}
): Promise<LoadedSpaceKnowledgeBases> {
  const pageSize = options.pageSize ?? DEFAULT_KB_PAGE_SIZE;
  const explicitParamError = options.explicitParamError ?? null;
  const explicitKbIds = explicitParamError
    ? []
    : (options.explicitKbIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0);

  const explicitLookupsPromise: Promise<ExplicitLookupResult[]> =
    explicitKbIds.length > 0
      ? Promise.all(
          explicitKbIds.map((kbId) =>
            api
              .getKnowledgeBase(kbId, signal)
              .then((kb): ExplicitLookupResult => ({ kbId, kb, statusCode: 200 }))
              .catch((err): ExplicitLookupResult => {
                if (isAbortError(err) || signal.aborted) {
                  throw err;
                }
                const parsed = toPlatformApiError(err);
                return { kbId, kb: null, statusCode: parsed.status };
              })
          )
        )
      : Promise.resolve([]);

  const [explicitLookups, { byId, total, complete }] = await Promise.all([
    explicitLookupsPromise,
    loadPagedOptions(
      (page) => api.listKnowledgeBases(spaceId, { status: options.status, page, pageSize }, signal),
      signal,
      options.maxPages
    ),
  ]);

  // Authoritative fail-closed validation of explicit kbId parameters (never falls back to list cache on detail error)
  let explicitScopeError: string | null = explicitParamError;
  if (!explicitScopeError && explicitLookups.length > 0) {
    for (const lookup of explicitLookups) {
      if (!lookup.kb) {
        if (lookup.statusCode === 403) {
          explicitScopeError =
            '你无权访问指定的知识库，已阻止自动回退，请重新选择可用知识库。';
        } else if (lookup.statusCode === 404) {
          explicitScopeError =
            '指定的知识库不存在或不可访问，已阻止自动回退，请重新选择可用知识库。';
        } else {
          explicitScopeError =
            '指定知识库详情校验失败，已阻止自动回退，请稍后重试或重新选择可用知识库。';
        }
        break;
      }
      if (lookup.kb.id !== lookup.kbId) {
        explicitScopeError =
          '指定知识库详情校验失败（返回标识不一致），已阻止自动回退，请重新选择可用知识库。';
        break;
      }
      if (lookup.kb.spaceId !== spaceId) {
        explicitScopeError =
          '指定的知识库不属于当前空间，已阻止自动回退，请重新选择当前空间的可用知识库。';
        break;
      }
      byId.set(lookup.kb.id, lookup.kb);
      if (lookup.kb.status !== 'ACTIVE') {
        explicitScopeError = `指定的知识库「${lookup.kb.name}」已归档，无法参与提问，请重新选择可用知识库。`;
        break;
      }
    }
  }

  return {
    items: Array.from(byId.values()),
    total: Math.max(total, byId.size),
    complete,
    explicitScopeError,
  };
}
