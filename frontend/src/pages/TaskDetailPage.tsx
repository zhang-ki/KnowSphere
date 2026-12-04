import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import {
  applyTaskSnapshot,
  createTaskViewState,
  isTerminalStatus,
  runTaskEventStream,
  type TaskStreamConnection,
  type TaskViewState,
} from '../api/taskEvents';
import type {
  KnowledgeBase,
  ResultReferenceItem,
  Space,
  Task,
} from '../api/types';
import {
  ExecutionModeBadge,
  ResultStatusDetailBadge,
  RoleBadge,
  SpaceTypeBadge,
  TaskOperationBadge,
  TaskStatusBadge,
} from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

interface TaskHeadState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  task: Task | null;
  knowledgeBases: KnowledgeBase[];
  error: PlatformApiError | null;
}

const CONNECTION_LABELS: Record<TaskStreamConnection, string> = {
  connecting: '正在建立 SSE 事件流连接...',
  live: 'SSE 实时事件流已连接（持久化事件重放与增量监听）',
  reconnecting: 'SSE 连接中断，正在通过服务端快照恢复并使用 Last-Event-ID 重连...',
  closed: '任务已到达终态或事件流已关闭',
  error: 'SSE 事件流连接异常，当前仅展示服务端最近一次确认状态',
};

export function TaskDetailPage(): React.ReactElement {
  const { spaceId = '', taskId = '' } = useParams<{
    spaceId: string;
    taskId: string;
  }>();
  const { api, persona, selectSpace } = useAppContext();
  const navigate = useNavigate();

  const [reloadTick, setReloadTick] = useState(0);
  const [streamTick, setStreamTick] = useState(0);

  const headKey = `${persona}:${spaceId}:${taskId}:${reloadTick}`;
  const currentHeadKeyRef = useRef(headKey);
  currentHeadKeyRef.current = headKey;

  const [headState, setHeadState] = useState<TaskHeadState>({
    key: headKey,
    status: 'loading',
    space: null,
    task: null,
    knowledgeBases: [],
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
  }>({
    key: headKey,
    status: 'closed',
    error: null,
  });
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
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;
  const refCheckAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    refCheckAbortRef.current?.abort();
    setCheckingRefId(null);
    setRefAuthError(null);
    setSnapshotError(null);
    setRefreshingSnapshot(false);
  }, [spaceId, taskId, persona]);

  useEffect(() => {
    return () => {
      refCheckAbortRef.current?.abort();
    };
  }, []);

  // Load Space + Task snapshot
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
      knowledgeBases: [],
      error: null,
    });
    setViewState({ key: keySnapshot, data: null });
    setConnection({ key: keySnapshot, status: 'closed', error: null });

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      api.getTask(taskId, controller.signal),
      api.listKnowledgeBases(spaceId, { page: 1, pageSize: 100 }, controller.signal),
    ])
      .then(([space, task, kbRes]) => {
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
            space,
            task: null,
            knowledgeBases: kbRes.items,
            error: new PlatformApiError(404, {
              code: 'NOT_FOUND',
              message: '请求的任务不存在或不属于当前空间上下文',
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
          knowledgeBases: kbRes.items,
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
          knowledgeBases: [],
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, taskId, headKey]);

  // Subscribe to durable SSE stream when task is loaded and non-terminal
  const initialTask = headState.key === headKey ? headState.task : null;
  const isReady = headState.key === headKey && headState.status === 'ready' && initialTask !== null;

  useEffect(() => {
    if (!isReady || !initialTask) {
      return;
    }
    const keySnapshot = headKey;
    const initialView = createTaskViewState(initialTask);

    if (isTerminalStatus(initialView.status)) {
      setConnection({ key: keySnapshot, status: 'closed', error: null });
      return;
    }

    const controller = new AbortController();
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
        if (
          resource.spaceId !== spaceId ||
          resource.knowledgeBaseId !== ref.knowledgeBaseId
        ) {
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
        navigate(
          `/spaces/${spaceId}/knowledge-bases/${ref.knowledgeBaseId}/resources/${ref.resourceId}`
        );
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
          knowledgeBases: [],
          error: null,
        };

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载任务详情与事件流状态..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effectiveHead.error} onRetry={() => setReloadTick((t) => t + 1)} />
        <div>
          <Link to={`/spaces/${spaceId}/tasks`} className={styles.btnSecondary}>
            返回任务列表
          </Link>
        </div>
      </div>
    );
  }

  const { space, task, knowledgeBases } = effectiveHead;
  const activeView = viewState.key === headKey && viewState.data ? viewState.data : null;
  if (!space || !task || !activeView) {
    return <EmptyState title="未找到任务" description="目标任务不可用或当前不可见。" />;
  }

  const activeConnection =
    connection.key === headKey
      ? connection
      : { key: headKey, status: 'closed' as TaskStreamConnection, error: null };

  const scopedSnapshotError =
    snapshotError && snapshotError.key === headKey ? snapshotError.error : null;
  const scopedRefError =
    refAuthError && refAuthError.key === headKey ? refAuthError : null;

  const isMockExecution =
    activeView.executionMode === 'FAKE_AGENT_MOCK' ||
    activeView.result?.resultType === 'MOCK_PLACEHOLDER' ||
    activeView.result?.statusDetail === 'MOCK_RESULT';
  const agentContractVersion =
    activeView.executionMode === 'KNOWLEDGEWEAVER' ? 'kw-external-v1' : 'NONE/TBD';

  const kbNameMap = new Map(knowledgeBases.map((kb) => [kb.id, kb.name]));
  const canRetryLaunch = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';

  return (
    <div className={styles.page} data-testid={`task-detail-${task.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>任务详情与执行状态</h1>
            <TaskOperationBadge operation={task.operation} />
            <TaskStatusBadge status={activeView.status} />
            <ExecutionModeBadge mode={activeView.executionMode} />
            <RoleBadge role={space.role} />
            <SpaceTypeBadge type={space.type} />
          </div>
          <p className={styles.pageSubtitle}>
            任务 UUID: <code className={styles.mono}>{task.id}</code> · 关联 ID:{' '}
            <code className={styles.mono}>{task.correlationId}</code>
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}/tasks`} className={styles.btnSecondary}>
            返回任务列表
          </Link>
          {task.sessionId ? (
            <Link
              to={`/spaces/${space.id}/sessions/${task.sessionId}`}
              className={styles.btnSecondary}
            >
              返回所属会话
            </Link>
          ) : null}
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={refreshingSnapshot}
            onClick={() => void handleRefreshSnapshot()}
          >
            {refreshingSnapshot ? '刷新中...' : '刷新服务端状态快照'}
          </button>
        </div>
      </div>

      <section
        className={isMockExecution ? styles.noticeWarning : styles.noticeInfo}
        role="note"
        data-testid="task-execution-boundary"
      >
        <div className={styles.itemTitleRow}>
          <strong>执行模式与外部契约状态：</strong>
          <code>executionMode: {activeView.executionMode}</code>
          <code>agentContractVersion: {agentContractVersion}</code>
          {isMockExecution ? <code>isMockResult: true</code> : null}
        </div>
        <p className={styles.itemMeta}>
          {isMockExecution
            ? '当前任务由平台 FakeAgentPort 模拟执行（Mock 模式），所有状态与占位结果均为模拟演示输出，非真实 KnowledgeWeaver 推理结果。'
            : activeView.executionMode === 'UNBOUND'
              ? '当前尚未绑定外部 KnowledgeWeaver 适配器（agentContractVersion: NONE/TBD），仅记录平台侧请求状态。'
              : '当前任务已由已确认的 KnowledgeWeaver 外部契约适配器执行。'}
        </p>
      </section>

      {scopedSnapshotError ? <ErrorAlert error={scopedSnapshotError} /> : null}

      <section className={styles.card} aria-labelledby="task-input-heading">
        <h2 id="task-input-heading" className={styles.cardTitle}>
          任务请求上下文
        </h2>
        <p className={styles.itemTitle}>{task.input.question}</p>
        {task.input.focusHints && task.input.focusHints.length > 0 ? (
          <p className={styles.itemMeta}>
            聚焦提示 (focusHints)：{task.input.focusHints.join('、')}
          </p>
        ) : null}
        <dl className={styles.metaList}>
          <div className={styles.metaItem}>
            <dt>服务端确认状态</dt>
            <dd data-testid="task-confirmed-status">{activeView.status}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>目标知识库 ({task.knowledgeBaseIds.length})</dt>
            <dd>
              {task.knowledgeBaseIds
                .map((id) => kbNameMap.get(id) ?? id)
                .join('、')}
            </dd>
          </div>
          <div className={styles.metaItem}>
            <dt>创建时间</dt>
            <dd>{task.createdAt}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>最近更新时间</dt>
            <dd>{activeView.updatedAt ?? task.updatedAt}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.card} aria-labelledby="task-sse-heading">
        <div className={styles.pageHeader}>
          <div>
            <h2 id="task-sse-heading" className={styles.cardTitle}>
              SSE 实时事件流与状态时间线
            </h2>
            <p className={styles.pageSubtitle} role="status" data-testid="sse-connection-status">
              {CONNECTION_LABELS[activeConnection.status]}
              {activeView.lastEventId ? `（Last-Event-ID: ${activeView.lastEventId}）` : ''}
            </p>
          </div>
          {!isTerminalStatus(activeView.status) ? (
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => setStreamTick((t) => t + 1)}
            >
              重新订阅事件流
            </button>
          ) : null}
        </div>

        {activeConnection.status === 'error' && activeConnection.error ? (
          <ErrorAlert
            error={activeConnection.error}
            onRetry={() => setStreamTick((t) => t + 1)}
          />
        ) : null}

        {!isTerminalStatus(activeView.status) || activeView.progressMessage ? (
          <div className={styles.noticeInfo} role="status" data-testid="task-progress-note">
            <strong>阶段说明：</strong>
            {activeView.progressMessage ?? '等待服务端推送下一步状态确认...'}
            <span>（量化进度百分比未由外部契约确认，percent 保持 null）</span>
          </div>
        ) : null}

        {activeView.timeline.length === 0 ? (
          <EmptyState
            title="当前以服务端任务快照为准"
            description="任务事件时间线暂无新增推送帧，当前页面展示的是 GET /api/v1/tasks/{taskId} 确认的最新快照。"
          />
        ) : (
          <ol className={styles.timeline} data-testid="task-event-timeline">
            {activeView.timeline.map((entry) => (
              <li key={entry.key} className={styles.timelineItem}>
                <div className={styles.itemTitleRow}>
                  <strong>{entry.label}</strong>
                  <code>{entry.type}</code>
                  {entry.eventId ? <code className={styles.mono}>{entry.eventId}</code> : null}
                  {entry.status ? <TaskStatusBadge status={entry.status} /> : null}
                </div>
                {entry.message ? <p className={styles.itemMeta}>{entry.message}</p> : null}
                <p className={styles.hint}>{entry.occurredAt || '—'}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {activeView.status === 'FAILED' && activeView.error ? (
        <section
          className={styles.card}
          role="alert"
          aria-labelledby="task-error-heading"
          data-testid="task-failed-summary"
        >
          <div className={styles.pageHeader}>
            <h2 id="task-error-heading" className={styles.cardTitle}>
              任务执行失败摘要
            </h2>
            <code>{activeView.error.code}</code>
          </div>
          <p>{activeView.error.message}</p>
          <p className={styles.itemMeta}>
            可重试：{activeView.error.retryable ? '是' : '否'} · 发生时间：
            {activeView.error.occurredAt}
          </p>
          {activeView.error.retryable && canRetryLaunch ? (
            <div>
              <Link
                to={
                  task.sessionId
                    ? `/spaces/${space.id}/sessions/${task.sessionId}`
                    : `/spaces/${space.id}/tasks`
                }
                className={styles.btnPrimary}
              >
                前往重新发起任务
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      {activeView.result ? (
        <section
          className={styles.card}
          aria-labelledby="task-result-heading"
          data-testid="task-result-projection"
        >
          <div className={styles.pageHeader}>
            <div>
              <div className={styles.itemTitleRow}>
                <h2 id="task-result-heading" className={styles.cardTitle}>
                  {activeView.result.title ?? '任务结果展示投影'}
                </h2>
                <ResultStatusDetailBadge detail={activeView.result.statusDetail} />
                <code>{activeView.result.resultType}</code>
                {isMockExecution ? (
                  <span className={styles.itemMeta}>
                    <strong>[Mock 占位输出 · isMockResult: true]</strong>
                  </span>
                ) : null}
              </div>
              <p className={styles.itemMeta}>
                结果投影 ID: <code className={styles.mono}>{activeView.result.id}</code> ·
                storageRef: <code className={styles.mono}>{activeView.result.storageRef ?? '—'}</code>{' '}
                · 生成时间: {activeView.result.createdAt}
              </p>
            </div>
          </div>

          <p data-testid="task-result-summary">{activeView.result.summary}</p>

          {activeView.result.unansweredItems.length > 0 ? (
            <div>
              <h3 className={styles.label}>未回答 / 待核实事项</h3>
              <ul className={styles.capabilityList}>
                {activeView.result.unansweredItems.map((item, idx) => (
                  <li key={`${idx}-${item}`} className={styles.capabilityItem}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div>
            {scopedRefError ? (
              <div data-testid="reference-auth-error">
                <ErrorAlert error={scopedRefError.error} />
              </div>
            ) : null}
            {activeView.result.references.length === 0 ? (
              <>
                <h3 className={styles.label}>
                  受控结果引用 ({activeView.result.references.length})
                </h3>
                <EmptyState
                  title="暂无受控结果引用"
                  description="当前结果投影未附带资源或证据引用条目。"
                />
              </>
            ) : (
              <details
                className={styles.chatRefDetails}
                data-testid="task-result-references-details"
              >
                <summary className={styles.chatRefSummary}>
                  受控结果引用 ({activeView.result.references.length}) · 点击展开查看证据详情
                </summary>
                <div className={styles.listStack}>
                  {activeView.result.references.map((ref) => {
                    const canOpenResource = Boolean(ref.knowledgeBaseId && ref.resourceId);
                    return (
                      <article
                        key={ref.id}
                        className={styles.referenceCard}
                        data-testid={`result-reference-${ref.id}`}
                      >
                        <div className={styles.itemTitleRow}>
                          <strong>{ref.displayLabel}</strong>
                          <code>{ref.referenceType}</code>
                          {ref.authorizationRequired ? (
                            <span className={styles.hint}>
                              受平台空间权限保护（打开前校验 spaceId 成员权限）
                            </span>
                          ) : null}
                        </div>
                        {ref.excerptSummary ? (
                          <p className={styles.itemMeta}>{ref.excerptSummary}</p>
                        ) : null}
                        <p className={styles.hint}>
                          {ref.locatorHint ? `位置提示：${ref.locatorHint} · ` : ''}
                          {ref.opaqueRef ? `opaqueRef: ${ref.opaqueRef}` : '无外部 opaqueRef'}
                        </p>
                        <div className={styles.itemActions}>
                          {canOpenResource ? (
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              disabled={checkingRefId === ref.id}
                              onClick={() => void handleAuthorizedReferenceOpen(ref)}
                            >
                              {checkingRefId === ref.id
                                ? '正在校验空间访问权限...'
                                : '授权校验并查看关联资源'}
                            </button>
                          ) : (
                            <span className={styles.hint}>
                              不透明外部占位引用，无平台本地资源跳转页
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
