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
import { IconBook, IconChevronDown, IconSliders } from './Icons';
import { ErrorAlert } from './StatusFeedback';
import {
  formatKbReadinessBadge,
  getKbReadiness,
  MAX_TASK_KNOWLEDGE_BASES,
  pickDefaultKbIds,
  resolveKbScope,
  type KbReadinessSummary,
} from '../utils/kbScope';

const sessionScopeMemory = new Map<string, string[]>();

function readSessionScope(storageKey: string | null): string[] | null {
  if (!storageKey) {
    return null;
  }
  const fallback = sessionScopeMemory.get(storageKey);
  if (fallback) return fallback;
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

function writeSessionScope(storageKey: string | null, kbIds: string[]): void {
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

export interface TaskLaunchFormProps {
  space: Space;
  knowledgeBases: KnowledgeBase[];
  sessions?: Session[];
  fixedSessionId?: string;
  compactScope?: boolean;
  openScopeSignal?: number;
  initialQuestion?: string;
  initialSelectedKbIds?: string[];
  explicitScopeError?: string | null;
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
  compactScope = false,
  openScopeSignal = 0,
  initialQuestion,
  initialSelectedKbIds,
  explicitScopeError = null,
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
  const [operation, setOperation] = useState<TaskOperation>('QNA');
  const [selectedSessionId, setSelectedSessionId] = useState<string>(fixedSessionId ?? '');
  const [manualIds, setManualIds] = useState<string[] | null>(null);
  const savedIds = useMemo(() => readSessionScope(sessionStorageKey), [sessionStorageKey]);
  const { ids: selectedKbIds, blocked: explicitScopeBlocked } = useMemo(
    () => resolveKbScope({
      active: activeKbs,
      explicit: initialSelectedKbIds,
      error: explicitScopeError,
      saved: savedIds,
      previous: fallbackSelectedKbIds,
      manual: manualIds,
    }),
    [activeKbs, initialSelectedKbIds, explicitScopeError, savedIds, fallbackSelectedKbIds, manualIds]
  );
  const [question, setQuestion] = useState(initialQuestion ?? '');
  const showScopeInitially = !compactScope || explicitScopeBlocked || openScopeSignal > 0;
  const [scopeOpen, setScopeOpen] = useState(showScopeInitially);
  const [scopeSearch, setScopeSearch] = useState('');
  const [showArchivedKbs, setShowArchivedKbs] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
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
    setManualIds(null);
    setQuestion(initialQuestion ?? '');
    setScopeOpen(showScopeInitially);
    setScopeSearch('');
    setShowArchivedKbs(false);
    setShowAdvanced(false);
    setFocusHintsText('');
    setIdempotencyKey(generateIdempotencyKey());
    setFormError(null);
    setValidationNotice(null);
  }, [scopeKey, fixedSessionId, initialSelectedKey, explicitScopeError, compactScope]);

  useEffect(() => {
    if (openScopeSignal > 0) {
      setScopeOpen(true);
    }
  }, [openScopeSignal]);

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

  useEffect(() => {
    if (explicitScopeBlocked) {
      setScopeOpen(true);
    } else if (manualIds === null && initialSelectedKbIds?.length) {
      writeSessionScope(sessionStorageKey, selectedKbIds);
    }
  }, [explicitScopeBlocked, initialSelectedKbIds, manualIds, selectedKbIds, sessionStorageKey]);

  const explicitScopeWarningText = useMemo(() => {
    if (!explicitScopeBlocked) {
      return null;
    }
    if (explicitScopeError) {
      return explicitScopeError;
    }
    if (initialSelectedKbIds && initialSelectedKbIds.length > 0) {
      const archivedMatch = initialSelectedKbIds
        .map((id) => archivedKbs.find((kb) => kb.id === id))
        .find((kb): kb is KnowledgeBase => Boolean(kb));
      if (archivedMatch) {
        return `指定的知识库「${archivedMatch.name}」已归档，无法参与提问，请重新选择可用知识库。`;
      }
    }
    return '指定的知识库不存在、无权限或不可用，已阻止自动回退，请重新选择可用知识库。';
  }, [explicitScopeBlocked, explicitScopeError, initialSelectedKbIds, archivedKbs]);

  const canWrite = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';

  const selectRange = (ids: string[]) => {
    setValidationNotice(null);
    setManualIds(ids);
    writeSessionScope(sessionStorageKey, ids);
  };

  const toggleKb = (kbId: string) => {
    if (selectedKbIds.includes(kbId)) {
      selectRange(selectedKbIds.filter((id) => id !== kbId));
    } else if (selectedKbIds.length >= MAX_TASK_KNOWLEDGE_BASES) {
      setValidationNotice(
        `单次提问最多选择 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库，请先取消其他知识库后再勾选。`
      );
    } else {
      selectRange([...selectedKbIds, kbId]);
    }
  };

  const selectAllActiveKbs = () => {
    selectRange(pickDefaultKbIds(activeKbs));
    if (activeKbs.length > MAX_TASK_KNOWLEDGE_BASES) {
      setValidationNotice(
        `单次提问最多选择 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库，已为你选中前 ${MAX_TASK_KNOWLEDGE_BASES} 个（优先含可提问资料的知识库）。`
      );
    }
  };

  const clearSelectedKbs = () => selectRange([]);

  const missingScope = explicitScopeBlocked || selectedKbIds.length === 0;
  const overScopeLimit = selectedKbIds.length > MAX_TASK_KNOWLEDGE_BASES;

  const submitQuestion = useCallback(async () => {
    if (submittingRef.current || submitting) {
      return;
    }
    if (missingScope) {
      setValidationNotice(
        explicitScopeWarningText ?? '请至少选择一个可用知识库作为搜索范围。'
      );
      setScopeOpen(true);
      return;
    }
    if (overScopeLimit) {
      setValidationNotice(
        `单次提问最多选择 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库，当前已选 ${selectedKbIds.length} 个，请先精简后再提交。`
      );
      setScopeOpen(true);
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
      if (compactScope) {
        setScopeOpen(false);
      }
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
  }, [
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
    missingScope,
    overScopeLimit,
    explicitScopeWarningText,
    compactScope,
    onTaskCreated,
  ]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      await submitQuestion();
    },
    [submitQuestion]
  );

  const selectedKbs = useMemo(() => {
    const selectedSet = new Set(selectedKbIds);
    return activeKbs.filter((kb) => selectedSet.has(kb.id));
  }, [activeKbs, selectedKbIds]);

  const selectedReadiness = useMemo(() => {
    return selectedKbs.reduce<KbReadinessSummary>(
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
  }, [selectedKbs]);

  const scopeSummaryLabel = useMemo(() => {
    if (selectedKbs.length === 0) {
      return '选择知识库';
    }
    if (selectedKbs.length === 1) {
      return selectedKbs[0]!.name;
    }
    return `${selectedKbs[0]!.name} 等 ${selectedKbs.length} 个库`;
  }, [selectedKbs]);

  const filteredActiveKbs = useMemo(() => {
    const q = scopeSearch.trim().toLowerCase();
    if (!q) return activeKbs;
    return activeKbs.filter((kb) => kb.name.toLowerCase().includes(q));
  }, [activeKbs, scopeSearch]);

  const noSearchableReason = useMemo(() => {
    if (selectedKbIds.length === 0 || selectedReadiness.searchable > 0) {
      return null;
    }
    if (selectedReadiness.indexing > 0) {
      return `所选范围暂无可提问资料（${selectedReadiness.indexing} 份正在建立索引），请稍候或选择其他知识库。`;
    }
    if (selectedReadiness.pendingSync > 0) {
      return `所选范围有 ${selectedReadiness.pendingSync} 份旧资料待同步，请前往知识库点击「立即同步」。`;
    }
    if (selectedReadiness.failed > 0) {
      return `所选范围有 ${selectedReadiness.failed} 份资料索引失败，请先重试同步或重新上传。`;
    }
    if (selectedReadiness.bookmark > 0) {
      return `所选范围仅包含 ${selectedReadiness.bookmark} 个网页链接（仅保存链接不参与问答），请先导入网页正文或上传文档。`;
    }
    if (selectedReadiness.archived > 0) {
      return `所选范围中的 ${selectedReadiness.archived} 份资料均已归档（不参与新提问），请先恢复资料或更换范围。`;
    }
    return '这个范围还没有资料，先添加文档、网页或代码仓库后再提问。';
  }, [selectedKbIds.length, selectedReadiness]);

  const scopedError = formError && formError.key === scopeKey ? formError.error : null;

  if (!canWrite) {
    return (
      <section
        className={styles.archivedStrip}
        aria-label="提问权限提示"
        data-testid="task-launch-card"
      >
        <span role="status" data-testid="task-permission-readonly-notice">
          {space.role === 'VIEWER'
            ? '你是当前空间的只读成员，暂不可发起提问。'
            : '当前空间已归档，恢复后才可发起提问。'}
        </span>
        <button type="button" className={styles.btnSecondary} disabled>
          发送提问
        </button>
      </section>
    );
  }

  return (
    <section
      className={styles.composerShell}
      aria-label={fixedSessionId ? '向知识库提问' : '发起新的提问或调查'}
      data-testid="task-launch-card"
    >
      {explicitScopeWarningText ? (
        <div
          className={styles.noticeWarning}
          role="alert"
          data-testid="kb-explicit-scope-error"
        >
          {explicitScopeWarningText}
        </div>
      ) : null}

      {validationNotice && validationNotice !== explicitScopeWarningText ? (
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

      <form onSubmit={handleSubmit} className={styles.composerShell}>
        {scopeOpen ? (
          <div
            ref={scopeSectionRef}
            className={styles.scopePanel}
            data-testid="kb-scope-selector"
          >
            <div className={styles.scopeHeader}>
              <span className={styles.label}>
                将搜索以下知识库（已选 {selectedKbIds.length} / {activeKbs.length}
                {activeKbs.length > MAX_TASK_KNOWLEDGE_BASES
                  ? `，单次最多 ${MAX_TASK_KNOWLEDGE_BASES} 个`
                  : ''}
                ）
              </span>
              {activeKbs.length > 1 || archivedKbs.length > 0 ? (
                <div className={styles.rowActions}>
                  {activeKbs.length > 1 ? (
                    <>
                      <button
                        type="button"
                        className={styles.linkBtn}
                        disabled={submitting}
                        onClick={selectAllActiveKbs}
                      >
                        {activeKbs.length > MAX_TASK_KNOWLEDGE_BASES
                          ? `选中前 ${MAX_TASK_KNOWLEDGE_BASES} 个`
                          : '全选'}
                      </button>
                      <button
                        type="button"
                        className={styles.linkBtn}
                        disabled={submitting}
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
                  {compactScope ? (
                    <button
                      type="button"
                      className={styles.subtleActionBtn}
                      onClick={() => setScopeOpen(false)}
                    >
                      收起
                    </button>
                  ) : null}
                </div>
              ) : compactScope ? (
                <button
                  type="button"
                  className={styles.subtleActionBtn}
                  onClick={() => setScopeOpen(false)}
                >
                  收起
                </button>
              ) : null}
            </div>

            {activeKbs.length > 5 ? (
              <input
                type="search"
                className={styles.scopeSearchInput}
                placeholder="筛选知识库名称…"
                aria-label="筛选知识库"
                value={scopeSearch}
                onChange={(e) => setScopeSearch(e.target.value)}
              />
            ) : null}

            {knowledgeBases.length === 0 ? (
              <p className={styles.hint}>
                当前空间还没有知识库，先前往左侧「知识库」新建并添加资料。
              </p>
            ) : (
              <div className={styles.kbChipList}>
                {filteredActiveKbs.map((kb) => {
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
                        disabled={submitting}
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
                单次提问最多选择 {MAX_TASK_KNOWLEDGE_BASES} 个知识库（当前共 {activeKbs.length} 个可用，已优先保留前 {MAX_TASK_KNOWLEDGE_BASES} 个）。
              </p>
            ) : null}
          </div>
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

        <div className={styles.composerBox}>
          <label htmlFor="task-question-input" className="sr-only">
            输入你的问题
          </label>
          <textarea
            ref={questionInputRef}
            id="task-question-input"
            name="question"
            rows={2}
            required
            minLength={1}
            maxLength={4000}
            className={styles.composerTextarea}
            placeholder={
              mode === 'mock'
                ? '输入问题（演示模式输入 [mock-fail] 可模拟执行失败）…'
                : operation === 'INVESTIGATION'
                  ? '对比不同文档或历史版本的差异，例如：新旧版本的参数变化与影响范围…'
                  : '继续提问，或粘贴要核对的关键词…（Ctrl+Enter 发送）'
            }
            value={question}
            disabled={submitting}
            onChange={(e) => {
              setValidationNotice(null);
              setQuestion(e.target.value);
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void submitQuestion();
              }
            }}
          />

          {showAdvanced ? (
            <div className={styles.advancedBody} data-testid="task-advanced-options">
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
                    disabled={submitting}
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
                  disabled={submitting}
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
                    disabled={submitting}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    disabled={submitting}
                    onClick={() => setIdempotencyKey(generateIdempotencyKey())}
                  >
                    重新生成
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          <div className={styles.composerToolbar}>
            <div className={styles.composerToolbarLeft}>
              <button
                type="button"
                className={styles.scopePillBtn}
                aria-expanded={scopeOpen}
                data-testid="kb-scope-trigger"
                onClick={() => setScopeOpen((prev) => !prev)}
              >
                <IconBook size={14} />
                <span>{scopeSummaryLabel}</span>
                {selectedKbs.length > 0 ? (
                  <span className={styles.scopePillMeta}>
                    {selectedReadiness.searchable} 份可用
                  </span>
                ) : null}
                <IconChevronDown size={13} />
              </button>

              <button
                type="button"
                className={styles.subtleActionBtn}
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((prev) => !prev)}
              >
                <IconSliders size={13} />
                <span>高级</span>
              </button>
            </div>

            <div className={styles.composerToolbarRight}>
              <div className={styles.modeSegment} role="group" aria-label="提问模式">
                <button
                  type="button"
                  className={`${styles.modeSegBtn} ${operation === 'QNA' ? styles.modeSegBtnActive : ''}`}
                  disabled={submitting}
                  onClick={() => setOperation('QNA')}
                >
                  知识问答
                </button>
                <button
                  type="button"
                  className={`${styles.modeSegBtn} ${operation === 'INVESTIGATION' ? styles.modeSegBtnActive : ''}`}
                  disabled={submitting}
                  onClick={() => setOperation('INVESTIGATION')}
                >
                  深度调查
                </button>
              </div>

              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={submitting || missingScope || overScopeLimit}
              >
                {submitting ? '正在提交...' : '发送提问'}
              </button>
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
