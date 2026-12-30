import { answerText } from '../utils/citations';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import {
  applyTaskSnapshot,
  createTaskViewState,
  isTerminalStatus,
  loadTerminalTaskTimeline,
  runTaskEventStream,
  type TaskStreamConnection,
  type TaskViewState,
} from '../api/taskEvents';
import type { ResultReferenceItem, Space, Task } from '../api/types';
import {
  CitationSourceList,
  InvestigationTracePanel,
} from '../components/InvestigationTracePanel';
import { MarkdownContent } from '../components/MarkdownContent';
import {
  ExecutionModeBadge,
  ResultStatusDetailBadge,
  TaskOperationBadge,
  TaskStatusBadge,
} from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import { buildCitationJumpUrl } from '../utils/citations';
import { formatFriendlyTime } from '../utils/format';
import { formatTaskErrorMessage } from '../utils/taskError';
import styles from './Pages.module.css';

interface TaskHeadState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  task: Task | null;
  error: PlatformApiError | null;
}

const STREAM_LABELS: Record<TaskStreamConnection, string> = {
  connecting: '正在建立实时进度连接...',
  live: '实时接收进度中',
  reconnecting: '连接暂时中断，正在自动重连...',
  closed: '已完成',
  error: '实时连接中断',
};

export function TaskDetailPage(): React.ReactElement {
  const { spaceId = '', taskId = '' } = useParams<{
    spaceId: string;
    taskId: string;
  }>();
  const { api, persona, selectSpace } = useAppContext();
  const navigate = useNavigate();

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [streamTick, setStreamTick] = useState(0);
  const headKey = `${persona}:${spaceId}:${taskId}:${headReloadTick}`;

  const [headState, setHeadState] = useState<TaskHeadState>({
    key: headKey,
    status: 'loading',
    space: null,
    task: null,
    error: null,
  });

  const [viewState, setViewState] = useState<{ key: string; data: TaskViewState | null }>({
    key: headKey,
    data: null,
  });
  const [connection, setConnection] = useState<{
    key: string;
    status: TaskStreamConnection;
    error: PlatformApiError | null;
  }>({ key: headKey, status: 'connecting', error: null });

  const [refreshingSnapshot, setRefreshingSnapshot] = useState(false);
  const [snapshotError, setSnapshotError] = useState<{
    key: string;
    error: PlatformApiError;
  } | null>(null);

  const [checkingRefId, setCheckingRefId] = useState<string | null>(null);
  const [refAuthError, setRefAuthError] = useState<{
    key: string;
    refId: string;
    error: PlatformApiError;
  } | null>(null);

  const headSeqRef = useRef(0);
  const currentHeadKeyRef = useRef(headKey);
  currentHeadKeyRef.current = headKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;
  const refCheckAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setCheckingRefId(null);
    setRefAuthError(null);
    setSnapshotError(null);
    return () => {
      refCheckAbortRef.current?.abort();
    };
  }, [spaceId, taskId, persona]);

  useEffect(() => {
    const controller = new AbortController();
    headSeqRef.current += 1;
    const mySeq = headSeqRef.current;
    const keySnapshot = headKey;

    setHeadState({
      key: keySnapshot,
      status: 'loading',
      space: null,
      task: null,
      error: null,
    });

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      api.getTask(taskId, controller.signal),
    ])
      .then(([space, task]) => {
        if (
          controller.signal.aborted ||
          mySeq !== headSeqRef.current ||
          currentHeadKeyRef.current !== keySnapshot
        ) {
          return;
        }
        if (task.spaceId !== space.id) {
          setHeadState({
            key: keySnapshot,
            status: 'error',
            space: null,
            task: null,
            error: new PlatformApiError(404, {
              code: 'NOT_FOUND',
              message: '请求的提问记录不存在或不属于当前空间',
              requestId: 'client-task-space-isolation',
              details: [],
            }),
          });
          return;
        }
        setHeadState({
          key: keySnapshot,
          status: 'ready',
          space,
          task,
          error: null,
        });
        setViewState({ key: keySnapshot, data: createTaskViewState(task) });
        selectSpaceRef.current(space.id);
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== headSeqRef.current) {
          return;
        }
        setHeadState({
          key: keySnapshot,
          status: 'error',
          space: null,
          task: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, taskId, headKey]);

  const initialTask = headState.key === headKey ? headState.task : null;
  const isReady = headState.key === headKey && headState.status === 'ready' && initialTask !== null;

  useEffect(() => {
    if (!isReady || !initialTask) {
      return;
    }
    const keySnapshot = headKey;
    const initialView = createTaskViewState(initialTask);

    const controller = new AbortController();

    if (isTerminalStatus(initialView.status)) {
      setConnection({ key: keySnapshot, status: 'closed', error: null });
      void loadTerminalTaskTimeline({
        api,
        initial: initialView,
        signal: controller.signal,
      })
        .then((hydrated) => {
          if (
            controller.signal.aborted ||
            currentHeadKeyRef.current !== keySnapshot ||
            hydrated.timeline.length === 0
          ) {
            return;
          }
          setViewState((prev) => {
            const base = prev.key === keySnapshot && prev.data ? prev.data : initialView;
            if (base.timeline.length >= hydrated.timeline.length) {
              return prev;
            }
            return {
              key: keySnapshot,
              data: {
                ...base,
                timeline: hydrated.timeline,
                lastEventId: hydrated.lastEventId ?? base.lastEventId,
                lastEventSeq: Math.max(base.lastEventSeq, hydrated.lastEventSeq),
              },
            };
          });
        })
        .catch(() => {
          // Terminal snapshot is already complete; leave page readable if history replay fails.
        });
      return () => controller.abort();
    }

    void runTaskEventStream({
      api,
      initial: initialView,
      signal: controller.signal,
      onState: (next) => {
        if (!controller.signal.aborted && currentHeadKeyRef.current === keySnapshot) {
          setViewState({ key: keySnapshot, data: next });
        }
      },
      onConnection: (status, err) => {
        if (!controller.signal.aborted && currentHeadKeyRef.current === keySnapshot) {
          setConnection({ key: keySnapshot, status, error: err ?? null });
        }
      },
    });

    return () => controller.abort();
  }, [api, isReady, initialTask, headKey, streamTick]);

  const handleRefreshSnapshot = useCallback(async () => {
    if (refreshingSnapshot) {
      return;
    }
    const keySnapshot = headKey;
    setRefreshingSnapshot(true);
    setSnapshotError(null);
    try {
      const latest = await api.getTask(taskId);
      if (currentHeadKeyRef.current !== keySnapshot) {
        return;
      }
      setViewState((prev) => {
        const base =
          prev.key === keySnapshot && prev.data ? prev.data : createTaskViewState(latest);
        return { key: keySnapshot, data: applyTaskSnapshot(base, latest) };
      });
    } catch (err) {
      if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
        setSnapshotError({ key: keySnapshot, error: toPlatformApiError(err) });
      }
    } finally {
      if (currentHeadKeyRef.current === keySnapshot) {
        setRefreshingSnapshot(false);
      }
    }
  }, [api, taskId, headKey, refreshingSnapshot]);

  const handleAuthorizedReferenceOpen = useCallback(
    async (ref: ResultReferenceItem) => {
      if (!ref.knowledgeBaseId || !ref.resourceId || checkingRefId) {
        return;
      }
      const keySnapshot = headKey;
      refCheckAbortRef.current?.abort();
      const controller = new AbortController();
      refCheckAbortRef.current = controller;
      setCheckingRefId(ref.id);
      setRefAuthError(null);

      try {
        const resource = await api.getResource(ref.resourceId, controller.signal);
        if (controller.signal.aborted || currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        if (resource.spaceId !== spaceId || resource.knowledgeBaseId !== ref.knowledgeBaseId) {
          setRefAuthError({
            key: keySnapshot,
            refId: ref.id,
            error: new PlatformApiError(403, {
              code: 'FORBIDDEN',
              message: '引用目标资源不属于当前授权空间或知识库，已阻止跨空间跳转。',
              requestId: 'client-ref-auth-check',
              details: [],
            }),
          });
          return;
        }
        const targetUrl = buildCitationJumpUrl(spaceId, ref);
        if (targetUrl) {
          navigate(targetUrl);
        }
      } catch (err) {
        if (
          !isAbortError(err) &&
          !controller.signal.aborted &&
          currentHeadKeyRef.current === keySnapshot
        ) {
          setRefAuthError({
            key: keySnapshot,
            refId: ref.id,
            error: toPlatformApiError(err),
          });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setCheckingRefId(null);
        }
      }
    },
    [api, spaceId, headKey, checkingRefId, navigate]
  );

  const effectiveHead: TaskHeadState =
    headState.key === headKey
      ? headState
      : {
          key: headKey,
          status: 'loading',
          space: null,
          task: null,
          error: null,
        };

  // Only fetch labels for this task. A missing label must not block the answer or SSE.
  const [labels, setLabels] = useState<{ key: string; names: Map<string, string> }>();
  const taskKbIds = effectiveHead.task?.knowledgeBaseIds;
  useEffect(() => {
    if (!taskKbIds?.length) return;
    const controller = new AbortController();
    const ids = [...new Set(taskKbIds)];
    void Promise.allSettled(ids.map((id) => api.getKnowledgeBase(id, controller.signal)))
      .then((results) => {
        if (controller.signal.aborted) return;
        const names = new Map<string, string>();
        results.forEach((result, index) => {
          if (result.status !== 'fulfilled') return;
          const kb = result.value;
          if (kb.id === ids[index] && kb.spaceId === spaceId) names.set(kb.id, kb.name);
        });
        setLabels({ key: headKey, names });
      });
    return () => controller.abort();
  }, [api, headKey, spaceId, taskKbIds]);

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载回答详情..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert
          error={effectiveHead.error}
          onRetry={() => setHeadReloadTick((t) => t + 1)}
        />
        <div>
          <Link to={`/spaces/${spaceId}/tasks`} className={styles.btnSecondary}>
            返回提问记录
          </Link>
        </div>
      </div>
    );
  }

  const { space, task } = effectiveHead;
  if (!space || !task) {
    return <EmptyState title="未找到提问记录" description="目标任务不可用或已被移除。" />;
  }

  const activeView =
    viewState.key === headKey && viewState.data ? viewState.data : createTaskViewState(task);
  const connStatus: TaskStreamConnection =
    connection.key === headKey ? connection.status : 'connecting';
  const connError = connection.key === headKey ? connection.error : null;
  const scopedSnapshotErr =
    snapshotError && snapshotError.key === headKey ? snapshotError.error : null;
  const scopedRefError = refAuthError && refAuthError.key === headKey ? refAuthError : null;

  const kbNames = task.knowledgeBaseIds.map((id) =>
    labels?.key === headKey ? labels.names.get(id) ?? '知识库' : '知识库'
  );
  const isMockExecution =
    task.executionMode === 'FAKE_AGENT_MOCK' ||
    activeView.result?.statusDetail === 'MOCK_RESULT' ||
    activeView.result?.resultType === 'MOCK_PLACEHOLDER';
  const isInsufficient = activeView.result?.statusDetail === 'INSUFFICIENT';
  const isConflicted = activeView.result?.statusDetail === 'CONFLICTED';
  const canRetryTask = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';
  const retryBaseUrl = task.sessionId
    ? `/spaces/${space.id}/sessions/${task.sessionId}`
    : `/spaces/${space.id}/tasks`;
  const retryParams = new URLSearchParams({ prefill: task.input.question });
  for (const id of task.knowledgeBaseIds) retryParams.append('kbId', id);
  const retryWithQuestionUrl = `${retryBaseUrl}?${retryParams}`;

  return (
    <div className={styles.pageNarrow} data-testid={`task-detail-${task.id}`}>
      {/* First Screen: Editorial Question Header */}
      <div className={styles.sessionHeaderBar}>
        <div className={styles.sessionHeaderMain}>
          <div className={styles.editorialScopeLine}>
            <TaskOperationBadge operation={task.operation} />
            {activeView.status !== 'SUCCEEDED' ? (
              <TaskStatusBadge status={activeView.status} />
            ) : null}
            {activeView.result && activeView.result.statusDetail !== 'ANSWERED' ? (
              <ResultStatusDetailBadge detail={activeView.result.statusDetail} />
            ) : null}
            {isMockExecution ? <ExecutionModeBadge mode="FAKE_AGENT_MOCK" /> : null}
            <span>{kbNames.join('、')}</span>
            <span title={task.createdAt}>· {formatFriendlyTime(task.createdAt)}</span>
          </div>
          <h1 className={styles.pageTitle} data-testid="task-question-heading">
            {task.input.question}
          </h1>
        </div>
        <div className={styles.headerActions}>
          {task.sessionId ? (
            <Link to={`/spaces/${space.id}/sessions/${task.sessionId}`} className={styles.btnSecondary}>
              回到对话
            </Link>
          ) : null}
          <Link to={`/spaces/${space.id}/tasks`} className={styles.btnGhost}>
            提问记录
          </Link>
        </div>
      </div>

      {scopedSnapshotErr ? <ErrorAlert error={scopedSnapshotErr} /> : null}

      {/* First Screen: Live Progress (when non-terminal) */}
      {!isTerminalStatus(activeView.status) ? (
        <section className={styles.card} role="status" aria-live="polite" data-testid="task-live-progress">
          <div className={styles.pageHeader}>
            <div>
              <h2 className={styles.cardTitle}>
                {activeView.status === 'RUNNING'
                  ? '正在从知识库检索资料并生成回答...'
                  : '提问已收到，正在排队准备检索...'}
              </h2>
              <p className={styles.hint} data-testid="sse-connection-status">
                连接状态：{STREAM_LABELS[connStatus]}
              </p>
            </div>
            <div className={styles.rowActions}>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={refreshingSnapshot}
                onClick={() => void handleRefreshSnapshot()}
              >
                {refreshingSnapshot ? '刷新中...' : '刷新最新状态'}
              </button>
              {connStatus === 'error' || connStatus === 'closed' ? (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => setStreamTick((t) => t + 1)}
                >
                  重新连接进度流
                </button>
              ) : null}
            </div>
          </div>
          {connError ? (
            <div className={styles.noticeWarning} style={{ marginTop: 8 }}>
              实时进度连接中断（{connError.message}），任务仍在后台继续执行，可点击「刷新最新状态」或「重新连接进度流」恢复。
            </div>
          ) : null}
        </section>
      ) : null}

      {/* First Screen: Failure Card */}
      {activeView.status === 'FAILED' ? (() => {
        const friendlyError = formatTaskErrorMessage(activeView.error);
        return (
          <section className={styles.card} role="alert" data-testid="task-failed-summary">
            <h2 className={styles.cardTitle}>本次提问未能完成</h2>
            <p className={styles.noticeWarning} data-testid="task-error-friendly-message">
              {friendlyError.summary}
            </p>
            {friendlyError.technicalDetail ? (
              <details
                className={styles.hint}
                style={{ marginTop: 6 }}
                data-testid="task-error-technical-details"
              >
                <summary style={{ cursor: 'pointer' }}>技术详情</summary>
                <div style={{ marginTop: 4, wordBreak: 'break-word' }}>
                  {friendlyError.technicalDetail}
                </div>
              </details>
            ) : null}
            {canRetryTask ? (
              <div className={styles.rowActions} style={{ marginTop: 10 }}>
                <Link to={retryWithQuestionUrl} className={styles.btnPrimary}>
                  修改问题重试
                </Link>
                <Link to={`${retryWithQuestionUrl}&adjustScope=1`} className={styles.btnSecondary}>
                  调整知识库范围
                </Link>
              </div>
            ) : null}
          </section>
        );
      })() : null}

      {/* First Screen: Editorial Answer + Direct Citations */}
      {activeView.result ? (
        <section
          className={styles.editorialAnswerBlock}
          aria-labelledby="task-result-heading"
          data-testid="task-result-projection"
        >
          <h2 id="task-result-heading" className="sr-only">
            回答
          </h2>
          {isMockExecution ? (
            <span className={styles.hint} data-testid="mock-result-note">
              当前为本地演示模式输出（非真实知识库检索）
            </span>
          ) : null}

          {isConflicted ? (
            <div className={styles.conflictBox} role="status" data-testid="conflicted-banner">
              <strong>不同资料给出了矛盾的结论</strong> — 以下已列出各方原文依据，请结合生效时间与适用范围核对。
            </div>
          ) : null}

          {isInsufficient ? (
            <div className={styles.insufficientBox} role="status" data-testid="insufficient-banner">
              <strong>所选知识库里找不到足够依据</strong>
              <p className={styles.hint} style={{ margin: '4px 0 10px' }}>
                请确认目标资料已显示「可以提问」，或者切换知识库范围、换个问法再试。
              </p>
              {canRetryTask ? (
                <div className={styles.rowActions}>
                  <Link to={retryWithQuestionUrl} className={styles.btnPrimary}>
                    修改问题
                  </Link>
                  <Link to={`${retryWithQuestionUrl}&adjustScope=1`} className={styles.btnSecondary}>
                    调整知识库范围
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}

          <MarkdownContent
            content={answerText(activeView.result.summary)}
            testId="task-result-summary"
          />

          {activeView.result.unansweredItems.length > 0 ? (
            <div className={styles.noticeInfo}>
              <strong>仍待进一步核实：</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                {activeView.result.unansweredItems.map((item, idx) => (
                  <li key={`${idx}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className={styles.sourcesSection}>
            <h3 className={styles.sourcesLabel}>
              参考来源（{activeView.result.references.length}）
            </h3>

            {scopedRefError ? (
              <div data-testid="reference-auth-error">
                <ErrorAlert error={scopedRefError.error} />
              </div>
            ) : null}

            {activeView.result.references.length === 0 ? (
              <p className={styles.hint}>
                {activeView.result.intentTrace?.bypassRetrieval
                  ? '本次为日常交流，无需检索知识库原文。'
                  : activeView.result.statusDetail === 'ANSWERED'
                    ? '本次回答基于资料目录或元信息汇总，无需附带正文切片来源。'
                    : '本次回答未附带可定位的原文出处。'}
              </p>
            ) : (
              <CitationSourceList
                references={activeView.result.references}
                checkingRefId={checkingRefId}
                knowledgeBaseNames={labels?.key === headKey ? labels.names : undefined}
                onOpenReference={(ref) => void handleAuthorizedReferenceOpen(ref)}
              />
            )}
          </div>

          {(activeView.result.toolTraces && activeView.result.toolTraces.length > 0) ||
          activeView.result.intentTrace ? (
            <InvestigationTracePanel
              references={activeView.result.references}
              toolTraces={activeView.result.toolTraces}
              intentTrace={activeView.result.intentTrace}
            />
          ) : null}
        </section>
      ) : null}

      {/* Technical Details (Collapsed by default) */}
      <TechnicalDetails
        title="技术详情（任务 ID、状态时间线与协议信息）"
        testId="task-technical-details"
        items={[
          { label: '任务 ID', value: task.id },
          { label: '会话 ID', value: task.sessionId },
          { label: '空间 ID', value: space.id },
          { label: '结果投影 ID', value: activeView.result?.id },
          { label: '执行模式', value: task.executionMode, copyable: false },
          { label: 'storageRef', value: activeView.result?.storageRef },
          { label: '错误代码', value: activeView.error?.code },
          { label: '创建时间', value: task.createdAt, copyable: false },
          { label: '完成时间', value: task.finishedAt ?? activeView.updatedAt, copyable: false },
        ]}
      >
        <div className={styles.rowActions} style={{ justifyContent: 'space-between' }}>
          <span className={styles.hint} data-testid="task-progress-note">
            状态事件记录（{activeView.timeline.length} 条）
          </span>
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={refreshingSnapshot}
            onClick={() => void handleRefreshSnapshot()}
          >
            {refreshingSnapshot ? '同步中...' : '从服务端刷新快照'}
          </button>
        </div>

        <ol
          className={styles.timeline}
          aria-label="任务状态时间线"
          data-testid="task-event-timeline"
        >
          {activeView.timeline.map((item) => (
            <li key={item.key} className={styles.timelineItem}>
              <div className={styles.timelineRow}>
                <code>{item.type}</code>
                <span className={styles.hint}>
                  {item.status ? `${item.status} · ` : ''}
                  {item.eventId ? item.eventId : item.label} · {item.occurredAt}
                </span>
              </div>
              {item.message ? <div className={styles.hint}>{item.message}</div> : null}
            </li>
          ))}
        </ol>
      </TechnicalDetails>
    </div>
  );
}
