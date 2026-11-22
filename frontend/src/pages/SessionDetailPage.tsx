import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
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
  const { api, persona, selectSpace } = useAppContext();

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [tasksReloadTick, setTasksReloadTick] = useState(0);
  const [createdTaskNotice, setCreatedTaskNotice] = useState<{ key: string; task: Task } | null>(
    null
  );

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

  useEffect(() => {
    setPage(1);
    setCreatedTaskNotice(null);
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
            会话 UUID: <code className={styles.mono}>{session.id}</code> · 所属空间:{' '}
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
          任务已受理排队（服务端确认状态：<strong>{scopedCreated.status}</strong>，执行模式：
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
                会话任务历史
              </h2>
              <p className={styles.pageSubtitle}>
                仅展示服务端确认状态；进入任务详情可订阅持久 SSE 事件流与查看受控结果引用。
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
                <option value="ALL">全部任务状态</option>
                <option value="QUEUED">QUEUED</option>
                <option value="DISPATCHED">DISPATCHED</option>
                <option value="RUNNING">RUNNING</option>
                <option value="SUCCEEDED">SUCCEEDED</option>
                <option value="FAILED">FAILED</option>
              </select>
            </div>
          </div>

          {effectiveTasks.status === 'loading' ? (
            <LoadingSkeleton label="正在加载会话任务历史..." rows={2} />
          ) : effectiveTasks.status === 'error' && effectiveTasks.error ? (
            <ErrorAlert
              error={effectiveTasks.error}
              onRetry={() => setTasksReloadTick((t) => t + 1)}
            />
          ) : effectiveTasks.data && effectiveTasks.data.items.length === 0 ? (
            <EmptyState
              title="当前会话暂无任务"
              description="可在右侧表单选择已授权的 ACTIVE 知识库并提交问答或调查任务。"
            />
          ) : effectiveTasks.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveTasks.data.items.map((task) => (
                  <article
                    key={task.id}
                    className={styles.itemCard}
                    data-testid={`task-card-${task.id}`}
                  >
                    <div className={styles.itemMain}>
                      <div className={styles.itemTitleRow}>
                        <TaskOperationBadge operation={task.operation} />
                        <TaskStatusBadge status={task.status} />
                        <ExecutionModeBadge mode={task.executionMode} />
                      </div>
                      <h3 className={styles.itemTitle}>
                        <Link to={`/spaces/${space.id}/tasks/${task.id}`}>
                          {task.input.question}
                        </Link>
                      </h3>
                      <p className={styles.itemMeta}>
                        任务 UUID: <code className={styles.mono}>{task.id}</code> · 更新时间:{' '}
                        {task.updatedAt}
                      </p>
                    </div>
                    <div className={styles.itemActions}>
                      <Link
                        to={`/spaces/${space.id}/tasks/${task.id}`}
                        className={styles.btnPrimary}
                      >
                        查看详情 / SSE
                      </Link>
                    </div>
                  </article>
                ))}
              </div>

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
            </>
          ) : null}
        </section>

        <TaskLaunchForm
          space={space}
          knowledgeBases={knowledgeBases}
          fixedSessionId={session.id}
          onTaskCreated={(task) => {
            setCreatedTaskNotice({ key: headKey, task });
            setTasksReloadTick((t) => t + 1);
          }}
        />
      </div>
    </div>
  );
}
