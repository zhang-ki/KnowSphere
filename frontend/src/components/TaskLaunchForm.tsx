import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { KnowledgeBase, Session, Space, Task, TaskOperation } from '../api/types';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import styles from '../pages/Pages.module.css';
import { StatusBadge } from './RoleBadge';
import { ErrorAlert } from './StatusFeedback';

export interface TaskLaunchFormProps {
  space: Space;
  knowledgeBases: KnowledgeBase[];
  sessions?: Session[];
  fixedSessionId?: string;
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
  onTaskCreated,
}: TaskLaunchFormProps): React.ReactElement {
  const { api, persona } = useAppContext();

  const scopeKey = `${persona}:${space.id}:${fixedSessionId ?? ''}`;
  const currentScopeKeyRef = useRef(scopeKey);
  currentScopeKeyRef.current = scopeKey;

  const [operation, setOperation] = useState<TaskOperation>('QNA');
  const [selectedSessionId, setSelectedSessionId] = useState<string>(fixedSessionId ?? '');
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>([]);
  const [question, setQuestion] = useState('');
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
    setSelectedKbIds([]);
    setQuestion('');
    setFocusHintsText('');
    setIdempotencyKey(generateIdempotencyKey());
    setFormError(null);
    setValidationNotice(null);
  }, [scopeKey, fixedSessionId]);

  useEffect(() => {
    return () => {
      submitAbortRef.current?.abort();
    };
  }, []);

  // Auto-prune selections if KB list refreshes and removes a previously selected id
  useEffect(() => {
    const validIds = new Set(knowledgeBases.filter((kb) => kb.status === 'ACTIVE').map((kb) => kb.id));
    setSelectedKbIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [knowledgeBases]);

  const canWrite = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';
  const activeKbs = knowledgeBases.filter((kb) => kb.status === 'ACTIVE');
  const archivedKbs = knowledgeBases.filter((kb) => kb.status === 'ARCHIVED');

  const toggleKb = (kbId: string) => {
    setValidationNotice(null);
    setSelectedKbIds((prev) =>
      prev.includes(kbId) ? prev.filter((id) => id !== kbId) : [...prev, kbId]
    );
  };

  const handleSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (submittingRef.current || submitting) {
        return;
      }
      if (selectedKbIds.length === 0) {
        setValidationNotice('请至少选择一个 ACTIVE 状态的知识库后再提交任务。');
        return;
      }
      const trimmedQuestion = question.trim();
      if (!trimmedQuestion) {
        setValidationNotice('请输入问题或调查目标。');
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
        const created = await api.createTask(
          {
            operation,
            spaceId: space.id,
            knowledgeBaseIds: selectedKbIds,
            sessionId: effectiveSessionId,
            input: hints.length > 0 ? { question: trimmedQuestion, focusHints: hints } : { question: trimmedQuestion },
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

  const scopedError = formError && formError.key === scopeKey ? formError.error : null;

  return (
    <section className={styles.card} aria-labelledby="task-launch-heading" data-testid="task-launch-card">
      <h2 id="task-launch-heading" className={styles.cardTitle}>
        发起问答 / 调查任务
      </h2>
      <p className={styles.hint}>
        提交后平台返回 <code>202 Accepted</code>（初始状态 <code>QUEUED</code>），不直接同步返回答案。
        当前外部协议为 <code>NONE/TBD</code>，由 <code>FakeAgentPort</code> 模拟执行。
      </p>

      {!canWrite ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="task-permission-readonly-notice"
        >
          当前您在此空间的角色为 <strong>{space.role}</strong>。
          {space.role === 'VIEWER'
            ? 'VIEWER 角色为只读权限，不可创建会话或发起任务（受服务端 RBAC 403 控制）。'
            : '当前空间已归档，不可发起新任务。'}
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
                生成新 Idempotency-Key
              </button>
            ) : undefined
          }
        />
      ) : null}

      <form className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.field}>
          <label htmlFor="task-operation-select" className={styles.label}>
            任务类型 (operation)
          </label>
          <select
            id="task-operation-select"
            name="operation"
            className={styles.select}
            value={operation}
            disabled={!canWrite || submitting}
            onChange={(e) => setOperation(e.target.value as TaskOperation)}
          >
            <option value="QNA">QNA · 知识问答</option>
            <option value="INVESTIGATION">INVESTIGATION · 深度调查</option>
          </select>
        </div>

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
              <option value="">不关联会话（空间独立任务）</option>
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

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>选择已授权知识库（仅 ACTIVE 可选，至少 1 个）</legend>
          {knowledgeBases.length === 0 ? (
            <p className={styles.hint}>
              当前空间暂无知识库，请先在空间详情创建知识库并上传/登记资源。
            </p>
          ) : (
            <div className={styles.checkboxList}>
              {activeKbs.map((kb) => {
                const checked = selectedKbIds.includes(kb.id);
                return (
                  <label key={kb.id} className={styles.checkboxRow}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canWrite || submitting}
                      onChange={() => toggleKb(kb.id)}
                    />
                    <span>
                      <strong>{kb.name}</strong>（资源数: {kb.resourceCount}）{' '}
                      <StatusBadge status={kb.status} />
                    </span>
                  </label>
                );
              })}
              {archivedKbs.map((kb) => (
                <label
                  key={kb.id}
                  className={`${styles.checkboxRow} ${styles.checkboxRowDisabled}`}
                >
                  <input type="checkbox" checked={false} disabled />
                  <span>
                    {kb.name}（已归档不可用于新任务，服务端将返回 422 INVALID_STATE）{' '}
                    <StatusBadge status={kb.status} />
                  </span>
                </label>
              ))}
              {activeKbs.length === 0 ? (
                <p className={styles.hint}>当前没有 ACTIVE 状态的知识库可供选择。</p>
              ) : null}
            </div>
          )}
        </fieldset>

        <div className={styles.field}>
          <label htmlFor="task-question-input" className={styles.label}>
            问题 / 调查目标 (input.question)
          </label>
          <textarea
            id="task-question-input"
            name="question"
            rows={3}
            required
            minLength={1}
            maxLength={4000}
            className={styles.input}
            placeholder="例如：这些材料对 2026 年市场规模有什么共同判断？（提示：在 Mock 模式中包含 [mock-fail] 可演练 FAILED 态）"
            value={question}
            disabled={!canWrite || submitting}
            onChange={(e) => {
              setValidationNotice(null);
              setQuestion(e.target.value);
            }}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="task-focus-hints-input" className={styles.label}>
            聚焦提示 / 补充说明（focusHints，可选，逗号或换行分隔）
          </label>
          <input
            id="task-focus-hints-input"
            name="focusHints"
            type="text"
            className={styles.input}
            placeholder="例如：市场规模, 同比增速"
            value={focusHintsText}
            disabled={!canWrite || submitting}
            onChange={(e) => setFocusHintsText(e.target.value)}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="task-idempotency-key" className={styles.label}>
            Idempotency-Key（幂等键）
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
              生成新 Key
            </button>
          </div>
        </div>

        <button
          type="submit"
          className={styles.btnPrimary}
          disabled={!canWrite || submitting}
        >
          {submitting ? '提交中...' : '提交任务（202 排队）'}
        </button>
      </form>
    </section>
  );
}
