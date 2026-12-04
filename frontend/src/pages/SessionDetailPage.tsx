import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import {
  applyTaskSnapshot,
  createTaskViewState,
  isTerminalStatus,
  runTaskEventStream,
  type TaskViewState,
} from '../api/taskEvents';
import type {
  KnowledgeBase,
  Session,
  Space,
  Task,
  TaskListResponse,
  TaskStatus,
} from '../api/types';
import { Pagination } from '../components/Pagination';
import {
  ExecutionModeBadge,
  ResultStatusDetailBadge,
  RoleBadge,
  SpaceTypeBadge,
  StatusBadge,
  TaskOperationBadge,
  TaskStatusBadge,
} from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TaskLaunchForm } from '../components/TaskLaunchForm';
import { useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

interface SessionHeadState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  session: Session | null;
  knowledgeBases: KnowledgeBase[];
  error: PlatformApiError | null;
}

interface SessionTasksState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: TaskListResponse | null;
  error: PlatformApiError | null;
}

async function findSessionInSpace(
  api: ReturnType<typeof useAppContext>['api'],
  spaceId: string,
  sessionId: string,
  signal: AbortSignal
): Promise<Session | null> {
  let page = 1;
  const pageSize = 100;
  for (;;) {
    const res = await api.listSessions({ spaceId, page, pageSize }, signal);
    const hit = res.items.find((s) => s.id === sessionId);
    if (hit) {
      return hit;
    }
    if (page * pageSize >= res.total || res.items.length === 0) {
      return null;
    }
    page += 1;
  }
}

export function SessionDetailPage(): React.ReactElement {
  const { spaceId = '', sessionId = '' } = useParams<{
    spaceId: string;
    sessionId: string;
  }>();
  const { api, mode, persona, selectSpace } = useAppContext();

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [tasksReloadTick, setTasksReloadTick] = useState(0);
  const [createdTaskNotice, setCreatedTaskNotice] = useState<{ key: string; task: Task } | null>(
    null
  );
  const [liveTasks, setLiveTasks] = useState<Record<string, TaskViewState>>({});

  const headKey = `${persona}:${spaceId}:${sessionId}:${headReloadTick}`;
  const tasksBaseKey = `${persona}:${spaceId}:${sessionId}:${statusFilter}:${page}:${pageSize}`;
  const tasksKey = `${tasksBaseKey}:${tasksReloadTick}`;

  const [headState, setHeadState] = useState<SessionHeadState>({
    key: headKey,
    status: 'loading',
    space: null,
    session: null,
    knowledgeBases: [],
    error: null,
  });

  const [tasksState, setTasksState] = useState<SessionTasksState>({
    key: tasksKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const headSeqRef = useRef(0);
  const tasksSeqRef = useRef(0);
  const currentHeadKeyRef = useRef(headKey);
  currentHeadKeyRef.current = headKey;
  const currentTasksKeyRef = useRef(tasksKey);
  currentTasksKeyRef.current = tasksKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;
  const chatStreamRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPage(1);
    setCreatedTaskNotice(null);
    setLiveTasks({});
  }, [spaceId, sessionId, persona]);

  useEffect(() => {
    const controller = new AbortController();
    headSeqRef.current += 1;
    const mySeq = headSeqRef.current;
    const keySnapshot = headKey;

    setHeadState({
      key: keySnapshot,
      status: 'loading',
      space: null,
      session: null,
      knowledgeBases: [],
      error: null,
    });

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      findSessionInSpace(api, spaceId, sessionId, controller.signal),
      api.listKnowledgeBases(spaceId, { page: 1, pageSize: 100 }, controller.signal),
    ])
      .then(([space, session, kbRes]) => {
        if (
          controller.signal.aborted ||
          mySeq !== headSeqRef.current ||
          currentHeadKeyRef.current !== keySnapshot
        ) {
          return;
        }
        if (!session) {
          setHeadState({
            key: keySnapshot,
            status: 'error',
            space,
            session: null,
            knowledgeBases: kbRes.items,
            error: new PlatformApiError(404, {
              code: 'NOT_FOUND',
              message: '请求的会话不存在或不属于当前空间',
              requestId: 'client-session-scope',
              details: [],
            }),
          });
          return;
        }
        setHeadState({
          key: keySnapshot,
          status: 'ready',
          space,
          session,
          knowledgeBases: kbRes.items,
          error: null,
        });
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
          session: null,
          knowledgeBases: [],
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, sessionId, headKey]);

  useEffect(() => {
    const controller = new AbortController();
    tasksSeqRef.current += 1;
    const mySeq = tasksSeqRef.current;
    const keySnapshot = tasksKey;

    setTasksState((prev) =>
      prev.key.startsWith(`${tasksBaseKey}:`) && prev.status === 'ready'
        ? prev
        : { key: keySnapshot, status: 'loading', data: null, error: null }
    );

    api
      .listSessionTasks(
        sessionId,
        {
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          page,
          pageSize,
        },
        controller.signal
      )
      .then((res) => {
        if (
          controller.signal.aborted ||
          mySeq !== tasksSeqRef.current ||
          currentTasksKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setTasksState({ key: keySnapshot, status: 'ready', data: res, error: null });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== tasksSeqRef.current) {
          return;
        }
        setTasksState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, sessionId, statusFilter, page, pageSize, tasksBaseKey, tasksKey]);

  const effectiveHead: SessionHeadState =
    headState.key === headKey
      ? headState
      : {
          key: headKey,
          status: 'loading',
          space: null,
          session: null,
          knowledgeBases: [],
          error: null,
        };

  const effectiveTasks: SessionTasksState =
    tasksState.key.startsWith(`${tasksBaseKey}:`)
      ? tasksState
      : { key: tasksKey, status: 'loading', data: null, error: null };

  // Subscribe inline to live SSE streams for any non-terminal tasks in this session
  const activeTaskIdsKey = useMemo(() => {
    const items = effectiveTasks.data?.items ?? [];
    return items
      .filter((t) => {
        const live = liveTasks[t.id];
        const status = live ? live.status : t.status;
        return !isTerminalStatus(status);
      })
      .map((t) => t.id)
      .sort()
      .join(',');
  }, [effectiveTasks.data, liveTasks]);

  useEffect(() => {
    if (!activeTaskIdsKey) {
      return;
    }
    const items = effectiveTasks.data?.items ?? [];
    const ids = activeTaskIdsKey.split(',').filter(Boolean);
    const controllers: AbortController[] = [];

    const startStreams = () => {
      for (const id of ids) {
        const baseTask = items.find((t) => t.id === id);
        if (!baseTask || isTerminalStatus(baseTask.status)) {
          continue;
        }
        const controller = new AbortController();
        controllers.push(controller);
        const initialView = createTaskViewState(baseTask);

        void runTaskEventStream({
          api,
          initial: initialView,
          signal: controller.signal,
          onState: (nextView: TaskViewState) => {
            if (controller.signal.aborted) {
              return;
            }
            setLiveTasks((prev) => ({ ...prev, [id]: nextView }));
            if (isTerminalStatus(nextView.status)) {
              void api
                .getTask(id, controller.signal)
                .then((fresh) => {
                  if (!controller.signal.aborted) {
                    setLiveTasks((prev) => ({
                      ...prev,
                      [id]: {
                        ...applyTaskSnapshot(nextView, fresh),
                        status: fresh.status,
                        result: fresh.result ?? nextView.result,
                        error: fresh.error ?? nextView.error,
                        updatedAt: fresh.updatedAt,
                      },
                    }));
                  }
                })
                .catch(() => {
                  // ignore background refresh error; SSE state is already rendered
                });
            }
          },
        });
      }
    };

    // In live mode, attach SSE immediately; in mock mode, avoid mutating mock task state before an immediate navigation click.
    const timer = mode === 'mock' ? window.setTimeout(startStreams, 500) : null;
    if (timer === null) {
      startStreams();
    }

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      for (const c of controllers) {
        c.abort();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, mode, activeTaskIdsKey, sessionId]);

  const latestChatSignature = useMemo(() => {
    const items = effectiveTasks.data?.items ?? [];
    if (items.length === 0) {
      return '';
    }
    return items
      .map((t) => {
        const live = liveTasks[t.id];
        return `${t.id}:${live?.status ?? t.status}:${live?.result?.summary?.length ?? t.result?.summary?.length ?? 0}`;
      })
      .join('|');
  }, [effectiveTasks.data, liveTasks]);

  useEffect(() => {
    const el = chatStreamRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [sessionId, latestChatSignature]);

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载会话详情与知识库授权列表..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effectiveHead.error} onRetry={() => setHeadReloadTick((t) => t + 1)} />
        <div>
          <Link to={`/spaces/${spaceId}/sessions`} className={styles.btnSecondary}>
            返回会话列表
          </Link>
        </div>
      </div>
    );
  }

  const { space, session, knowledgeBases } = effectiveHead;
  if (!space || !session) {
    return <EmptyState title="未找到会话" description="目标会话不可用或不属于当前空间。" />;
  }

  const scopedCreated =
    createdTaskNotice && createdTaskNotice.key === headKey ? createdTaskNotice.task : null;

  const kbNameMap = new Map(knowledgeBases.map((kb) => [kb.id, kb.name]));
  // Display turns chronologically (oldest -> newest) for continuous chat reading
  const chronologicalTasks: Task[] = effectiveTasks.data
    ? [...effectiveTasks.data.items]
        .map((t) => {
          const live = liveTasks[t.id];
          if (!live) {
            return t;
          }
          return {
            ...t,
            status: live.status,
            executionMode: live.executionMode,
            result: live.result ?? t.result,
            error: live.error ?? t.error,
            updatedAt: live.updatedAt ?? t.updatedAt,
          };
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    : [];

  return (
    <div className={styles.page} data-testid={`session-detail-${session.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{session.title}</h1>
            <StatusBadge status={session.status} />
            <SpaceTypeBadge type={space.type} />
            <RoleBadge role={space.role} />
          </div>
          <p className={styles.pageSubtitle}>
            连续多轮会话（自动携带本会话历史问答上下文）· 会话 UUID:{' '}
            <code className={styles.mono}>{session.id}</code> · 所属空间:{' '}
            <Link to={`/spaces/${space.id}`}>{space.name}</Link>
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}/sessions`} className={styles.btnSecondary}>
            返回会话列表
          </Link>
          <Link to={`/spaces/${space.id}/tasks`} className={styles.btnSecondary}>
            查看空间全部任务
          </Link>
        </div>
      </div>

      {scopedCreated ? (
        <div className={styles.noticeSuccess} role="status" data-testid="task-created-banner">
          新提问已受理并在下方实时追踪（初始受理状态：
          <strong>{scopedCreated.status}</strong>，执行模式：
          <code>{scopedCreated.executionMode}</code>）。{' '}
          <Link to={`/spaces/${space.id}/tasks/${scopedCreated.id}`}>
            进入任务详情并订阅实时 SSE 事件流
          </Link>
        </div>
      ) : null}

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="session-tasks-heading">
          <div className={styles.pageHeader}>
            <div>
              <h2 id="session-tasks-heading" className={styles.cardTitle}>
                多轮对话记录
              </h2>
              <p className={styles.pageSubtitle}>
                按时间顺序展示连续问答与实时回答流；后续提问会自动携带同一会话中的近期问答上下文。
              </p>
            </div>
            <div>
              <label htmlFor="filter-session-task-status" className="sr-only">
                按任务状态筛选
              </label>
              <select
                id="filter-session-task-status"
                aria-label="按任务状态筛选"
                className={styles.select}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'ALL' | TaskStatus);
                  setPage(1);
                }}
              >
                <option value="ALL">全部轮次状态</option>
                <option value="QUEUED">QUEUED</option>
                <option value="DISPATCHED">DISPATCHED</option>
                <option value="RUNNING">RUNNING</option>
                <option value="SUCCEEDED">SUCCEEDED</option>
                <option value="FAILED">FAILED</option>
              </select>
            </div>
          </div>

          {effectiveTasks.status === 'loading' ? (
            <LoadingSkeleton label="正在加载会话对话记录..." rows={2} />
          ) : effectiveTasks.status === 'error' && effectiveTasks.error ? (
            <ErrorAlert
              error={effectiveTasks.error}
              onRetry={() => setTasksReloadTick((t) => t + 1)}
            />
          ) : chronologicalTasks.length === 0 ? (
            <EmptyState
              title="当前会话暂无对话"
              description="在右侧选择已授权的 ACTIVE 知识库并发送第一个问题，后续可直接在同一页面连续追问。"
            />
          ) : (
            <>
              <div
                ref={chatStreamRef}
                className={styles.chatStream}
                data-testid="session-chat-stream"
              >
                {chronologicalTasks.map((task) => {
                  const kbLabels = task.knowledgeBaseIds
                    .map((id) => kbNameMap.get(id) ?? id.slice(0, 8))
                    .join('、');
                  return (
                    <article
                      key={task.id}
                      className={styles.chatTurn}
                      data-testid={`task-card-${task.id}`}
                    >
                      <div className={styles.chatUserRow}>
                        <div className={styles.chatUserBubble}>
                          <div className={styles.itemTitleRow}>
                            <TaskOperationBadge operation={task.operation} />
                            <span
                              className={styles.itemMeta}
                              title={kbLabels ? `目标知识库: ${kbLabels}` : undefined}
                            >
                              目标知识库 ({task.knowledgeBaseIds.length})
                            </span>
                          </div>
                          <p className={styles.chatUserText}>{task.input.question}</p>
                        </div>
                      </div>

                      <div className={styles.chatAssistantRow}>
                        <div className={styles.chatAssistantBubble}>
                          <div className={styles.itemTitleRow}>
                            <TaskStatusBadge status={task.status} />
                            <ExecutionModeBadge mode={task.executionMode} />
                            {task.result ? (
                              <ResultStatusDetailBadge detail={task.result.statusDetail} />
                            ) : null}
                          </div>

                          {task.status === 'SUCCEEDED' && task.result ? (
                            <>
                              <p className={styles.chatAnswerBody}>{task.result.summary}</p>
                              {task.result.unansweredItems.length > 0 ? (
                                <p className={styles.itemMeta}>
                                  待核实 / 未覆盖：{task.result.unansweredItems.join('；')}
                                </p>
                              ) : null}
                              {task.result.references.length > 0 ? (
                                <details
                                  className={styles.chatRefDetails}
                                  data-testid={`chat-references-${task.id}`}
                                >
                                  <summary className={styles.chatRefSummary}>
                                    引用证据 ({task.result.references.length}) · 点击展开
                                  </summary>
                                  <div className={styles.chatRefList}>
                                    {task.result.references.map((ref) => (
                                      <div key={ref.id} className={styles.chatRefItem}>
                                        <div>
                                          <strong>{ref.displayLabel}</strong>
                                          {ref.locatorHint ? (
                                            <span className={styles.itemMeta}>
                                              {' '}
                                              · {ref.locatorHint}
                                            </span>
                                          ) : null}
                                        </div>
                                        {ref.excerptSummary ? (
                                          <span>{ref.excerptSummary}</span>
                                        ) : null}
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              ) : null}
                            </>
                          ) : task.status === 'FAILED' ? (
                            <p className={styles.chatAnswerBody}>
                              执行失败：{task.error?.code ?? 'FAILED'} —{' '}
                              {task.error?.message ?? '任务执行未成功'}
                            </p>
                          ) : (
                            <p className={styles.itemMeta}>
                              Agent 正在处理中（当前服务端状态：{task.status}），完成后会自动展示回答与引用...
                            </p>
                          )}

                          <div className={styles.chatTurnFooter}>
                            <span>
                              更新时间: {task.updatedAt} · 任务{' '}
                              <code className={styles.mono}>{task.id.slice(0, 8)}</code>
                            </span>
                            <Link to={`/spaces/${space.id}/tasks/${task.id}`}>
                              查看详情 / SSE
                            </Link>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {effectiveTasks.data ? (
                <Pagination
                  page={effectiveTasks.data.page}
                  pageSize={effectiveTasks.data.pageSize}
                  total={effectiveTasks.data.total}
                  onPageChange={setPage}
                  onPageSizeChange={(nextSize) => {
                    setPageSize(nextSize);
                    setPage(1);
                  }}
                  ariaLabel="会话任务列表分页"
                />
              ) : null}
            </>
          )}
        </section>

        <TaskLaunchForm
          space={space}
          knowledgeBases={knowledgeBases}
          fixedSessionId={session.id}
          onTaskCreated={(task) => {
            setCreatedTaskNotice({ key: headKey, task });
            setLiveTasks((prev) => ({ ...prev, [task.id]: createTaskViewState(task) }));
            setTasksReloadTick((t) => t + 1);
          }}
        />
      </div>
    </div>
  );
}
