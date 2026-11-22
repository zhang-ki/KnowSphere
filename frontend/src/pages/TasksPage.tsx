import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type {
  KnowledgeBase,
  Session,
  Space,
  Task,
  TaskListResponse,
  TaskOperation,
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

interface SpaceResourcesState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  knowledgeBases: KnowledgeBase[];
  sessions: Session[];
  error: PlatformApiError | null;
}

interface TasksQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: TaskListResponse | null;
  error: PlatformApiError | null;
}

export function TasksPage(): React.ReactElement {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const { api, persona, selectSpace } = useAppContext();

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [operationFilter, setOperationFilter] = useState<'ALL' | TaskOperation>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [listReloadTick, setListReloadTick] = useState(0);
  const [createdTaskNotice, setCreatedTaskNotice] = useState<{ key: string; task: Task } | null>(
    null
  );

  const headKey = `${persona}:${spaceId}:${headReloadTick}`;
  const listBaseKey = `${persona}:${spaceId}:${operationFilter}:${statusFilter}:${page}:${pageSize}`;
  const listKey = `${listBaseKey}:${listReloadTick}`;

  const [headState, setHeadState] = useState<SpaceResourcesState>({
    key: headKey,
    status: 'loading',
    space: null,
    knowledgeBases: [],
    sessions: [],
    error: null,
  });

  const [listState, setListState] = useState<TasksQueryState>({
    key: listKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const headSeqRef = useRef(0);
  const listSeqRef = useRef(0);
  const currentHeadKeyRef = useRef(headKey);
  currentHeadKeyRef.current = headKey;
  const currentListKeyRef = useRef(listKey);
  currentListKeyRef.current = listKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  useEffect(() => {
    setPage(1);
    setCreatedTaskNotice(null);
  }, [spaceId, persona]);

  useEffect(() => {
    const controller = new AbortController();
    headSeqRef.current += 1;
    const mySeq = headSeqRef.current;
    const keySnapshot = headKey;

    setHeadState({
      key: keySnapshot,
      status: 'loading',
      space: null,
      knowledgeBases: [],
      sessions: [],
      error: null,
    });

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      api.listKnowledgeBases(spaceId, { page: 1, pageSize: 100 }, controller.signal),
      api.listSessions({ spaceId, page: 1, pageSize: 100 }, controller.signal),
    ])
      .then(([space, kbRes, sessionRes]) => {
        if (
          controller.signal.aborted ||
          mySeq !== headSeqRef.current ||
          currentHeadKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setHeadState({
          key: keySnapshot,
          status: 'ready',
          space,
          knowledgeBases: kbRes.items,
          sessions: sessionRes.items,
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
          knowledgeBases: [],
          sessions: [],
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, headKey]);

  useEffect(() => {
    const controller = new AbortController();
    listSeqRef.current += 1;
    const mySeq = listSeqRef.current;
    const keySnapshot = listKey;

    setListState((prev) =>
      prev.key.startsWith(`${listBaseKey}:`) && prev.status === 'ready'
        ? prev
        : { key: keySnapshot, status: 'loading', data: null, error: null }
    );

    api
      .listTasks(
        {
          spaceId,
          operation: operationFilter === 'ALL' ? undefined : operationFilter,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          page,
          pageSize,
        },
        controller.signal
      )
      .then((res) => {
        if (
          controller.signal.aborted ||
          mySeq !== listSeqRef.current ||
          currentListKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setListState({ key: keySnapshot, status: 'ready', data: res, error: null });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== listSeqRef.current) {
          return;
        }
        setListState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, operationFilter, statusFilter, page, pageSize, listBaseKey, listKey]);

  const effectiveHead: SpaceResourcesState =
    headState.key === headKey
      ? headState
      : {
          key: headKey,
          status: 'loading',
          space: null,
          knowledgeBases: [],
          sessions: [],
          error: null,
        };

  const effectiveList: TasksQueryState =
    listState.key.startsWith(`${listBaseKey}:`)
      ? listState
      : { key: listKey, status: 'loading', data: null, error: null };

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载空间任务中心..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effectiveHead.error} onRetry={() => setHeadReloadTick((t) => t + 1)} />
        <div>
          <Link to="/spaces" className={styles.btnSecondary}>
            返回空间列表
          </Link>
        </div>
      </div>
    );
  }

  const { space, knowledgeBases, sessions } = effectiveHead;
  if (!space) {
    return <EmptyState title="未找到空间" description="目标空间不可用。" />;
  }

  const scopedCreated =
    createdTaskNotice && createdTaskNotice.key === headKey ? createdTaskNotice.task : null;

  return (
    <div className={styles.page} data-testid={`space-tasks-${space.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{space.name} — 任务列表与问答/调查发起</h1>
            <SpaceTypeBadge type={space.type} />
            <RoleBadge role={space.role} />
            <StatusBadge status={space.status} />
          </div>
          <p className={styles.pageSubtitle}>
            空间 UUID: <code className={styles.mono}>{space.id}</code>
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}`} className={styles.btnSecondary}>
            返回空间详情
          </Link>
          <Link to={`/spaces/${space.id}/sessions`} className={styles.btnPrimary}>
            会话工作台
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
        <section className={styles.listStack} aria-labelledby="tasks-list-heading">
          <div className={styles.filterBar}>
            <div className={styles.field}>
              <label htmlFor="filter-task-operation" className={styles.label}>
                任务类型 (operation)
              </label>
              <select
                id="filter-task-operation"
                className={styles.select}
                value={operationFilter}
                onChange={(e) => {
                  setOperationFilter(e.target.value as 'ALL' | TaskOperation);
                  setPage(1);
                }}
              >
                <option value="ALL">全部类型</option>
                <option value="QNA">QNA · 知识问答</option>
                <option value="INVESTIGATION">INVESTIGATION · 深度调查</option>
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="filter-task-status" className={styles.label}>
                服务端状态 (status)
              </label>
              <select
                id="filter-task-status"
                className={styles.select}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'ALL' | TaskStatus);
                  setPage(1);
                }}
              >
                <option value="ALL">全部状态</option>
                <option value="QUEUED">QUEUED</option>
                <option value="DISPATCHED">DISPATCHED</option>
                <option value="RUNNING">RUNNING</option>
                <option value="SUCCEEDED">SUCCEEDED</option>
                <option value="FAILED">FAILED</option>
              </select>
            </div>
          </div>

          <h2 id="tasks-list-heading" className="sr-only">
            空间任务列表
          </h2>

          {effectiveList.status === 'loading' ? (
            <LoadingSkeleton label="正在加载空间任务列表..." rows={2} />
          ) : effectiveList.status === 'error' && effectiveList.error ? (
            <ErrorAlert
              error={effectiveList.error}
              onRetry={() => setListReloadTick((t) => t + 1)}
            />
          ) : effectiveList.data && effectiveList.data.items.length === 0 ? (
            <EmptyState
              title="当前空间暂无任务"
              description="可在右侧表单选择 ACTIVE 知识库发起问答或深度调查任务。"
            />
          ) : effectiveList.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveList.data.items.map((task) => (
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
                        任务 UUID: <code className={styles.mono}>{task.id}</code> · 关联知识库数:{' '}
                        {task.knowledgeBaseIds.length} · 更新时间: {task.updatedAt}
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
                page={effectiveList.data.page}
                pageSize={effectiveList.data.pageSize}
                total={effectiveList.data.total}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
                ariaLabel="任务列表分页"
              />
            </>
          ) : null}
        </section>

        <TaskLaunchForm
          space={space}
          knowledgeBases={knowledgeBases}
          sessions={sessions}
          onTaskCreated={(task) => {
            setCreatedTaskNotice({ key: headKey, task });
            setListReloadTick((t) => t + 1);
          }}
        />
      </div>
    </div>
  );
}
