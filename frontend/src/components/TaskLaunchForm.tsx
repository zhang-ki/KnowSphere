import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { KnowledgeBase, Session, Space, Task, TaskOperation } from '../api/types';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import styles from '../pages/Pages.module.css';
import { ErrorAlert } from './StatusFeedback';

export const MAX_TASK_KNOWLEDGE_BASES = 20;

const sessionScopeMemory = new Map<string, string[]>();

function readSessionScope(storageKey: string | null): string[] | null {
  if (!storageKey) {
    return null;
  }
  const inMemory = sessionScopeMemory.get(storageKey);
  if (inMemory) {
    return inMemory;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
      sessionScopeMemory.set(storageKey, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts
  }
  return null;
}

function writeSessionScope(storageKey: string | null, kbIds: string[]): void {
  if (!storageKey) {
    return;
  }
  sessionScopeMemory.set(storageKey, kbIds);
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(kbIds));
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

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

function pickDefaultKbIds(activeKbs: KnowledgeBase[]): string[] {
  if (activeKbs.length <= MAX_TASK_KNOWLEDGE_BASES) {
    return activeKbs.map((kb) => kb.id);
  }
  const searchableFirst = [
    ...activeKbs.filter((kb) => getKbReadiness(kb).searchable > 0),
    ...activeKbs.filter((kb) => getKbReadiness(kb).searchable === 0),
  ];
  return searchableFirst.slice(0, MAX_TASK_KNOWLEDGE_BASES).map((kb) => kb.id);
}

export interface TaskLaunchFormProps {
  space: Space;
  knowledgeBases: KnowledgeBase[];
  sessions?: Session[];
  fixedSessionId?: string;
  initialQuestion?: string;
  initialSelectedKbIds?: string[];
  fallbackSelectedKbIds?: string[];
  questionInputRef?: React.RefObject<HTMLTextAreaElement | null>;
  scopeSectionRef?: React.RefObject<HTMLDivElement | null>;
  onTaskCreated: (task: Task) => void;
}

function parseFocusHints(raw: string): string[] {
  return raw
    .split(/[\n,，]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 10);
}

export function TaskLaunchForm({
  space,
  knowledgeBases,
  sessions,
  fixedSessionId,
  initialQuestion,
  initialSelectedKbIds,
  fallbackSelectedKbIds,
  questionInputRef,
  scopeSectionRef,
  onTaskCreated,
}: TaskLaunchFormProps): React.ReactElement {
  const { api, mode, persona } = useAppContext();

  const scopeKey = `${persona}:${space.id}:${fixedSessionId ?? ''}`;
  const sessionStorageKey = fixedSessionId
    ? `ks:session-kb-scope:${persona}:${space.id}:${fixedSessionId}`
    : null;
  const currentScopeKeyRef = useRef(scopeKey);
  currentScopeKeyRef.current = scopeKey;

  const activeKbs = useMemo(
    () => knowledgeBases.filter((kb) => kb.status === 'ACTIVE'),
    [knowledgeBases]
  );
  const archivedKbs = useMemo(
    () => knowledgeBases.filter((kb) => kb.status === 'ARCHIVED'),
    [knowledgeBases]
  );

  const initialSelectedKey = (initialSelectedKbIds ?? []).join(',');
  const fallbackSelectedKey = (fallbackSelectedKbIds ?? []).join(',');
  const activeKbIdsKey = activeKbs.map((kb) => kb.id).join(',');

  type ScopeSource = 'none' | 'default' | 'fallback' | 'saved' | 'explicit' | 'user';
  const scopeSourceRef = useRef<ScopeSource>('none');

  const [operation, setOperation] = useState<TaskOperation>('QNA');
  const [selectedSessionId, setSelectedSessionId] = useState<string>(fixedSessionId ?? '');
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>(() => {
    const validSet = new Set(activeKbs.map((kb) => kb.id));
    if (initialSelectedKbIds && initialSelectedKbIds.length > 0) {
      const matched = initialSelectedKbIds
        .filter((id) => validSet.has(id))
        .slice(0, MAX_TASK_KNOWLEDGE_BASES);
      if (matched.length > 0) {
        scopeSourceRef.current = 'explicit';
        return matched;
      }
    }
    const saved = readSessionScope(sessionStorageKey);
    if (saved) {
      const matched = saved.filter((id) => validSet.has(id)).slice(0, MAX_TASK_KNOWLEDGE_BASES);
      if (matched.length > 0) {
        scopeSourceRef.current = 'saved';
        return matched;
      }
    }
    if (fallbackSelectedKbIds && fallbackSelectedKbIds.length > 0) {
      const matched = fallbackSelectedKbIds
        .filter((id) => validSet.has(id))
        .slice(0, MAX_TASK_KNOWLEDGE_BASES);
      if (matched.length > 0) {
        scopeSourceRef.current = 'fallback';
        return matched;
      }
    }
    if (activeKbs.length > 0) {
      scopeSourceRef.current = 'default';
      return pickDefaultKbIds(activeKbs);
    }
    return [];
  });
  const [question, setQuestion] = useState(initialQuestion ?? '');
  const [showArchivedKbs, setShowArchivedKbs] = useState(false);
  const [focusHintsText, setFocusHintsText] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const submitAbortRef = useRef<AbortController | null>(null);
  const [formError, setFormError] = useState<{ key: string; error: PlatformApiError } | null>(null);
  const [validationNotice, setValidationNotice] = useState<string | null>(null);

  useEffect(() => {
    submitAbortRef.current?.abort();
    submittingRef.current = false;
    setSubmitting(false);
    setOperation('QNA');
    setSelectedSessionId(fixedSessionId ?? '');
    scopeSourceRef.current = 'none';
    setSelectedKbIds([]);
    setQuestion(initialQuestion ?? '');
    setShowArchivedKbs(false);
    setFocusHintsText('');
    setIdempotencyKey(generateIdempotencyKey());
    setFormError(null);
    setValidationNotice(null);
  }, [scopeKey, fixedSessionId, initialSelectedKey]);

  useEffect(() => {
    if (initialQuestion !== undefined && initialQuestion !== '') {
      setQuestion(initialQuestion);
    }
  }, [initialQuestion]);

  useEffect(() => {
    return () => {
      submitAbortRef.current?.abort();
    };
  }, []);

  // Resolve initial scope (explicit ?kbId= > saved session scope > latest session task > capped active default)
  // and prune removed/archived KBs without overwriting manual user choices.
  useEffect(() => {
    const validSet = new Set(activeKbs.map((kb) => kb.id));
    if (validSet.size === 0) {
      setSelectedKbIds([]);
      return;
    }

    const currentSource = scopeSourceRef.current;

    if (currentSource === 'none') {
      if (initialSelectedKbIds && initialSelectedKbIds.length > 0) {
        const matched = initialSelectedKbIds
          .filter((id) => validSet.has(id))
          .slice(0, MAX_TASK_KNOWLEDGE_BASES);
        if (matched.length > 0) {
          scopeSourceRef.current = 'explicit';
          setSelectedKbIds(matched);
          writeSessionScope(sessionStorageKey, matched);
          return;
        }
      }
      const saved = readSessionScope(sessionStorageKey);
      if (saved) {
        const matched = saved.filter((id) => validSet.has(id)).slice(0, MAX_TASK_KNOWLEDGE_BASES);
        if (matched.length > 0) {
          scopeSourceRef.current = 'saved';
          setSelectedKbIds(matched);
          return;
        }
      }
      if (fallbackSelectedKbIds && fallbackSelectedKbIds.length > 0) {
        const matched = fallbackSelectedKbIds
          .filter((id) => validSet.has(id))
          .slice(0, MAX_TASK_KNOWLEDGE_BASES);
        if (matched.length > 0) {
          scopeSourceRef.current = 'fallback';
          setSelectedKbIds(matched);
          return;
        }
      }
      scopeSourceRef.current = 'default';
      setSelectedKbIds(pickDefaultKbIds(activeKbs));
      return;
    }

    if (currentSource === 'default' && fallbackSelectedKbIds && fallbackSelectedKbIds.length > 0) {
      const matched = fallbackSelectedKbIds
        .filter((id) => validSet.has(id))
        .slice(0, MAX_TASK_KNOWLEDGE_BASES);
      if (matched.length > 0) {
        scopeSourceRef.current = 'fallback';
        setSelectedKbIds(matched);
        return;
      }
    }

    setSelectedKbIds((prev) => {
      const pruned = prev.filter((id) => validSet.has(id)).slice(0, MAX_TASK_KNOWLEDGE_BASES);
      if (pruned.length === prev.length && pruned.every((id, idx) => id === prev[idx])) {
        return prev;
      }
      if (currentSource === 'user' || currentSource === 'saved') {
        writeSessionScope(sessionStorageKey, pruned);
      }
      return pruned;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKbIdsKey, initialSelectedKey, fallbackSelectedKey, sessionStorageKey, scopeKey]);

  const canWrite = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';

  const toggleKb = (kbId: string) => {
    setValidationNotice(null);
    scopeSourceRef.current = 'user';
    setSelectedKbIds((prev) => {
      if (prev.includes(kbId)) {
        const next = prev.filter((id) => id !== kbId);
        writeSessionScope(sessionStorageKey, next);
        return next;
      }
      if (prev.length >= MAX_TASK_KNOWLEDGE_BASES) {
        setValidationNotice(
          `单次提问最多选择 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库，请先取消其他知识库后再勾选。`
        );
        return prev;
      }
      const next = [...prev, kbId];
      writeSessionScope(sessionStorageKey, next);
      return next;
    });
  };

  const selectAllActiveKbs = () => {
    setValidationNotice(null);
    scopeSourceRef.current = 'user';
    const next = pickDefaultKbIds(activeKbs);
    if (activeKbs.length > MAX_TASK_KNOWLEDGE_BASES) {
      setValidationNotice(
        `单次提问最多选择 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库，已为你选中前 ${MAX_TASK_KNOWLEDGE_BASES} 个（优先含可提问资料的知识库）。`
      );
    }
    setSelectedKbIds(next);
    writeSessionScope(sessionStorageKey, next);
  };

  const clearSelectedKbs = () => {
    setValidationNotice(null);
    scopeSourceRef.current = 'user';
    setSelectedKbIds([]);
    writeSessionScope(sessionStorageKey, []);
  };

  const handleSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (submittingRef.current || submitting) {
        return;
      }
      if (selectedKbIds.length === 0) {
        setValidationNotice('请至少选择一个可用知识库作为搜索范围。');
        return;
      }
      if (selectedKbIds.length > MAX_TASK_KNOWLEDGE_BASES) {
        setValidationNotice(
          `单次提问最多选择 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库，当前已选 ${selectedKbIds.length} 个，请先精简后再提交。`
        );
        return;
      }
      const trimmedQuestion = question.trim();
      if (!trimmedQuestion) {
        setValidationNotice('请输入你想了解的问题。');
        return;
      }

      const keySnapshot = scopeKey;
      const controller = new AbortController();
      submitAbortRef.current = controller;
      submittingRef.current = true;
      setSubmitting(true);
      setFormError(null);
      setValidationNotice(null);

      try {
        const hints = parseFocusHints(focusHintsText);
        const trimmedIdem = idempotencyKey.trim();
        const effectiveSessionId = fixedSessionId ?? (selectedSessionId.trim() || null);
        writeSessionScope(sessionStorageKey, selectedKbIds);
        const created = await api.createTask(
          {
            operation,
            spaceId: space.id,
            knowledgeBaseIds: selectedKbIds,
            sessionId: effectiveSessionId,
            input:
              hints.length > 0
                ? { question: trimmedQuestion, focusHints: hints }
                : { question: trimmedQuestion },
          },
          trimmedIdem || undefined,
          controller.signal
        );
        if (controller.signal.aborted || currentScopeKeyRef.current !== keySnapshot) {
          return;
        }
        setQuestion('');
        setFocusHintsText('');
        setIdempotencyKey(generateIdempotencyKey());
        onTaskCreated(created);
      } catch (err) {
        if (
          !isAbortError(err) &&
          !controller.signal.aborted &&
          currentScopeKeyRef.current === keySnapshot
        ) {
          setFormError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        submittingRef.current = false;
        if (currentScopeKeyRef.current === keySnapshot) {
          setSubmitting(false);
        }
      }
    },
    [
      api,
      space.id,
      scopeKey,
      sessionStorageKey,
      operation,
      selectedKbIds,
      selectedSessionId,
      fixedSessionId,
      question,
      focusHintsText,
      idempotencyKey,
      submitting,
      onTaskCreated,
    ]
  );

  const selectedReadiness = useMemo(() => {
    const selectedSet = new Set(selectedKbIds);
    return activeKbs
      .filter((kb) => selectedSet.has(kb.id))
      .reduce<KbReadinessSummary>(
        (acc, kb) => {
          const r = getKbReadiness(kb);
          acc.searchable += r.searchable;
          acc.indexing += r.indexing;
          acc.pendingSync += r.pendingSync;
          acc.failed += r.failed;
          acc.bookmark += r.bookmark;
          acc.archived += r.archived;
          acc.total += r.total;
          return acc;
        },
        { searchable: 0, indexing: 0, pendingSync: 0, failed: 0, bookmark: 0, archived: 0, total: 0 }
      );
  }, [activeKbs, selectedKbIds]);

  const noSearchableReason = useMemo(() => {
    if (selectedKbIds.length === 0 || selectedReadiness.searchable > 0) {
      return null;
    }
    if (selectedReadiness.indexing > 0) {
      return `当前所选知识库暂无可提问资料（有 ${selectedReadiness.indexing} 份正在建立索引），请等待索引完成后再提问，或勾选其他已有资料的知识库。`;
    }
    if (selectedReadiness.pendingSync > 0) {
      return `当前所选知识库中有 ${selectedReadiness.pendingSync} 份旧资料处于「待同步索引」状态，请前往知识库点击「立即同步」补建索引，或勾选其他已有资料的知识库。`;
    }
    if (selectedReadiness.failed > 0) {
      return `当前所选知识库暂无可提问资料（有 ${selectedReadiness.failed} 份索引失败），请先在知识库中重试同步或重新上传。`;
    }
    if (selectedReadiness.bookmark > 0) {
      return `当前所选知识库仅包含 ${selectedReadiness.bookmark} 个网页链接（仅保存链接不参与问答），请先导入网页正文或上传文档。`;
    }
    if (selectedReadiness.archived > 0) {
      return `当前所选知识库中的 ${selectedReadiness.archived} 份资料均已归档（不参与新提问），请先恢复资料或勾选其他知识库。`;
    }
    return '当前所选知识库还没有上传任何资料，请先前往知识库上传文档、导入网页或代码仓库。';
  }, [selectedKbIds.length, selectedReadiness]);

  const scopedError = formError && formError.key === scopeKey ? formError.error : null;

  return (
    <section
      className={styles.card}
      aria-labelledby="task-launch-heading"
      data-testid="task-launch-card"
    >
      <div className={styles.pageHeader}>
        <h2 id="task-launch-heading" className={styles.cardTitle}>
          {fixedSessionId ? '向知识库提问' : '发起新的提问或调查'}
        </h2>
        <div className={styles.rowActions} role="group" aria-label="提问模式">
          <button
            type="button"
            className={operation === 'QNA' ? styles.btnPrimary : styles.btnSecondary}
            disabled={!canWrite || submitting}
            onClick={() => setOperation('QNA')}
          >
            知识问答
          </button>
          <button
            type="button"
            className={operation === 'INVESTIGATION' ? styles.btnPrimary : styles.btnSecondary}
            disabled={!canWrite || submitting}
            onClick={() => setOperation('INVESTIGATION')}
          >
            深度调查
          </button>
        </div>
      </div>

      {!canWrite ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="task-permission-readonly-notice"
        >
          {space.role === 'VIEWER'
            ? '你是当前空间的只读成员，暂不可发起提问。'
            : '当前空间已归档，恢复后才可发起提问。'}
        </div>
      ) : null}

      {validationNotice ? (
        <div className={styles.noticeWarning} role="alert" data-testid="task-form-validation">
          {validationNotice}
        </div>
      ) : null}

      {scopedError ? (
        <ErrorAlert
          error={scopedError}
          extraAction={
            scopedError.code === 'CONFLICT' ? (
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => {
                  setIdempotencyKey(generateIdempotencyKey());
                  setFormError(null);
                }}
              >
                重试提交
              </button>
            ) : undefined
          }
        />
      ) : null}

      <form className={styles.form} onSubmit={handleSubmit}>
        <div
          ref={scopeSectionRef}
          className={styles.scopeBar}
          data-testid="kb-scope-selector"
        >
          <div className={styles.scopeHeader}>
            <span className={styles.label}>
              将搜索以下知识库（已选 {selectedKbIds.length} / {activeKbs.length}
              {activeKbs.length > MAX_TASK_KNOWLEDGE_BASES
                ? `，单次最多 ${MAX_TASK_KNOWLEDGE_BASES} 个`
                : ''}
              ）：
            </span>
            {activeKbs.length > 1 || archivedKbs.length > 0 ? (
              <div className={styles.rowActions}>
                {activeKbs.length > 1 ? (
                  <>
                    <button
                      type="button"
                      className={styles.linkBtn}
                      disabled={!canWrite || submitting}
                      onClick={selectAllActiveKbs}
                    >
                      {activeKbs.length > MAX_TASK_KNOWLEDGE_BASES
                        ? `选中前 ${MAX_TASK_KNOWLEDGE_BASES} 个`
                        : '全选'}
                    </button>
                    <button
                      type="button"
                      className={styles.linkBtn}
                      disabled={!canWrite || submitting}
                      onClick={clearSelectedKbs}
                    >
                      清空
                    </button>
                  </>
                ) : null}
                {archivedKbs.length > 0 ? (
                  <button
                    type="button"
                    className={styles.linkBtn}
                    aria-expanded={showArchivedKbs}
                    data-testid="toggle-archived-kbs-btn"
                    onClick={() => setShowArchivedKbs((prev) => !prev)}
                  >
                    {showArchivedKbs ? '隐藏已归档' : `已归档（${archivedKbs.length}）`}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {knowledgeBases.length === 0 ? (
            <p className={styles.hint}>
              当前空间还没有知识库，请先前往左侧「知识库」创建并上传文档。
            </p>
          ) : (
            <div className={styles.kbChipList}>
              {activeKbs.map((kb) => {
                const checked = selectedKbIds.includes(kb.id);
                const readinessLabel = formatKbReadinessBadge(kb);
                const readiness = getKbReadiness(kb);
                const chipTitle = `总资料 ${readiness.total} 份：可提问 ${readiness.searchable}、索引中 ${readiness.indexing}、待同步 ${readiness.pendingSync}、失败 ${readiness.failed}、仅保存链接 ${readiness.bookmark}、已归档 ${readiness.archived}`;
                const countToneClass =
                  readiness.searchable > 0
                    ? styles.kbChipCountReady
                    : readiness.failed > 0
                      ? styles.kbChipCountDanger
                      : readiness.indexing > 0 || readiness.pendingSync > 0
                        ? styles.kbChipCountWarn
                        : '';
                return (
                  <label
                    key={kb.id}
                    className={`${styles.kbChip} ${checked ? styles.kbChipSelected : ''}`}
                    title={chipTitle}
                    data-testid={`kb-scope-chip-${kb.id}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canWrite || submitting}
                      onChange={() => toggleKb(kb.id)}
                    />
                    <span>{kb.name}</span>
                    <span className={`${styles.kbChipCount} ${countToneClass}`}>
                      {readinessLabel}
                    </span>
                  </label>
                );
              })}
              {showArchivedKbs
                ? archivedKbs.map((kb) => (
                    <label
                      key={kb.id}
                      className={`${styles.kbChip} ${styles.kbChipDisabled}`}
                      title="已归档的知识库不会参与检索"
                    >
                      <input type="checkbox" checked={false} disabled />
                      <span>{kb.name}（已归档）</span>
                    </label>
                  ))
                : null}
              {activeKbs.length === 0 ? (
                <p className={styles.hint}>暂无可用知识库，请先新建或恢复知识库。</p>
              ) : null}
            </div>
          )}

          {activeKbs.length > MAX_TASK_KNOWLEDGE_BASES ? (
            <p className={styles.hint} data-testid="kb-scope-limit-notice">
              单次提问最多选择 {MAX_TASK_KNOWLEDGE_BASES} 个知识库（当前空间共 {activeKbs.length} 个可用知识库，已优先保留前 {MAX_TASK_KNOWLEDGE_BASES} 个）。
            </p>
          ) : null}

          {noSearchableReason ? (
            <div
              className={styles.noticeInfo}
              role="status"
              data-testid="kb-scope-readiness-notice"
            >
              {noSearchableReason}
            </div>
          ) : selectedKbIds.length > 0 && selectedReadiness.indexing > 0 ? (
            <p className={styles.hint} data-testid="kb-scope-indexing-hint">
              当前范围共 {selectedReadiness.searchable} 份资料可提问，另有 {selectedReadiness.indexing} 份正在建立索引（完成后自动纳入）。
            </p>
          ) : null}
        </div>

        <div className={styles.field}>
          <label htmlFor="task-question-input" className={styles.label}>
            输入你的问题
          </label>
          <textarea
            ref={questionInputRef}
            id="task-question-input"
            name="question"
            rows={3}
            required
            minLength={1}
            maxLength={4000}
            className={styles.input}
            placeholder={
              mode === 'mock'
                ? '输入问题（演示模式中输入 [mock-fail] 可模拟执行失败）'
                : operation === 'INVESTIGATION'
                  ? '例如：对比旧版本与新版本的参数变化，列出改动位置和影响范围...'
                  : '例如：这份 PDF 第 2 页的核心结论是什么？'
            }
            value={question}
            disabled={!canWrite || submitting}
            onChange={(e) => {
              setValidationNotice(null);
              setQuestion(e.target.value);
            }}
          />
        </div>

        <div className={styles.composerFooter}>
          <details className={styles.advancedOptions}>
            <summary className={styles.linkBtn}>高级选项</summary>
            <div className={styles.advancedBody}>
              {!fixedSessionId && sessions ? (
                <div className={styles.field}>
                  <label htmlFor="task-session-select" className={styles.label}>
                    关联会话（可选）
                  </label>
                  <select
                    id="task-session-select"
                    name="sessionId"
                    className={styles.select}
                    value={selectedSessionId}
                    disabled={!canWrite || submitting}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                  >
                    <option value="">不关联会话</option>
                    {sessions
                      .filter((s) => s.status === 'ACTIVE')
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                  </select>
                </div>
              ) : null}

              <div className={styles.field}>
                <label htmlFor="task-focus-hints-input" className={styles.label}>
                  关注关键词（可选，逗号或换行分隔）
                </label>
                <input
                  id="task-focus-hints-input"
                  name="focusHints"
                  type="text"
                  className={styles.input}
                  placeholder="例如：超时配置, 权限校验"
                  value={focusHintsText}
                  disabled={!canWrite || submitting}
                  onChange={(e) => setFocusHintsText(e.target.value)}
                />
              </div>

              <div className={styles.field}>
                <label htmlFor="task-idempotency-key" className={styles.label}>
                  请求幂等键（Idempotency-Key）
                </label>
                <div className={styles.inlineInputRow}>
                  <input
                    id="task-idempotency-key"
                    name="idempotencyKey"
                    type="text"
                    maxLength={128}
                    className={`${styles.input} ${styles.mono}`}
                    value={idempotencyKey}
                    disabled={!canWrite || submitting}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    disabled={!canWrite || submitting}
                    onClick={() => setIdempotencyKey(generateIdempotencyKey())}
                  >
                    重新生成
                  </button>
                </div>
              </div>
            </div>
          </details>

          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={!canWrite || submitting}
          >
            {submitting ? '正在提交...' : '发送提问'}
          </button>
        </div>
      </form>
    </section>
  );
}
