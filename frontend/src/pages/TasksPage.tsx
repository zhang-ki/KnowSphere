import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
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
  TaskOperationBadge,
  TaskStatusBadge,
} from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TaskLaunchForm } from '../components/TaskLaunchForm';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { useAppContext } from '../context/AppContext';
import { formatFriendlyTime } from '../utils/format';
import { loadAllSpaceKnowledgeBases, parseExplicitKbParams } from '../utils/knowledgeBases';
import { loadPagedOptions } from '../utils/pagedOptions';
import styles from './Pages.module.css';

interface SpaceResourcesState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  knowledgeBases: KnowledgeBase[];
  explicitScopeError: string | null;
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
  const [searchParams] = useSearchParams();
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

  const prefillQuestion = searchParams.get('prefill')?.trim() ?? '';
  const explicitKbParams = useMemo(
    () => parseExplicitKbParams(searchParams),
    [searchParams]
  );
  const explicitKbSignature = explicitKbParams.hasExplicitParam
    ? explicitKbParams.queryString
    : '';
  const initialSelectedKbIds = useMemo(
    () => (explicitKbParams.kbIds.length > 0 ? explicitKbParams.kbIds : undefined),
    [explicitKbParams.kbIds]
  );

  const headKey = `${persona}:${spaceId}:${explicitKbSignature}:${headReloadTick}`;
  const listBaseKey = `${persona}:${spaceId}:${operationFilter}:${statusFilter}:${page}:${pageSize}`;
  const listKey = `${listBaseKey}:${listReloadTick}`;

  const [headState, setHeadState] = useState<SpaceResourcesState>({
    key: headKey,
    status: 'loading',
    space: null,
    knowledgeBases: [],
    explicitScopeError: null,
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
      explicitScopeError: null,
      sessions: [],
      error: null,
    });

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      loadAllSpaceKnowledgeBases(api, spaceId, controller.signal, {
        explicitKbIds: explicitKbParams.kbIds,
        explicitParamError: explicitKbParams.invalidParamError,
      }),
      loadPagedOptions(
        (page) => api.listSessions({ spaceId, status: 'ACTIVE', page, pageSize: 100 }, controller.signal),
        controller.signal
      ),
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
          explicitScopeError: kbRes.explicitScopeError,
          sessions: Array.from(sessionRes.byId.values()),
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
          explicitScopeError: null,
          sessions: [],
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, explicitKbParams, headKey]);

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
          explicitScopeError: null,
          sessions: [],
          error: null,
        };

  const effectiveList: TasksQueryState =
    listState.key.startsWith(`${listBaseKey}:`)
      ? listState
      : { key: listKey, status: 'loading', data: null, error: null };

  const kbNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const kb of effectiveHead.knowledgeBases) {
      map.set(kb.id, kb.name);
    }
    return map;
  }, [effectiveHead.knowledgeBases]);

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载提问记录..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effectiveHead.error} onRetry={() => setHeadReloadTick((t) => t + 1)} />
        <div>
          <Link to="/spaces" className={styles.btnSecondary}>
            返回所有空间
          </Link>
        </div>
      </div>
    );
  }

  const { space, knowledgeBases, explicitScopeError, sessions } = effectiveHead;
  if (!space) {
    return <EmptyState title="未找到空间" description="目标空间不可用。" />;
  }

  const scopedCreated =
    createdTaskNotice && createdTaskNotice.key === headKey ? createdTaskNotice.task : null;

  return (
    <div className={styles.page} data-testid={`space-tasks-${space.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>提问记录</h1>
          <p className={styles.pageSubtitle}>
            {space.name} · 查看所有问答与深度调查结果，也可直接发起新提问。
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}/sessions`} className={styles.btnPrimary}>
            前往问答会话
          </Link>
          <Link to={`/spaces/${space.id}`} className={styles.btnSecondary}>
            管理知识库
          </Link>
        </div>
      </div>

      {scopedCreated ? (
        <div className={styles.noticeSuccess} role="status" data-testid="task-created-banner">
          提问已提交，正在后台检索与分析。{' '}
          <Link to={`/spaces/${space.id}/tasks/${scopedCreated.id}`}>
            立即查看实时进度与回答 →
          </Link>
        </div>
      ) : null}

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="tasks-list-heading">
          <div className={styles.filterBar}>
            <div className={styles.field}>
              <label htmlFor="filter-task-operation" className={styles.label}>
                提问方式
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
                <option value="ALL">全部方式</option>
                <option value="QNA">知识问答</option>
                <option value="INVESTIGATION">深度调查</option>
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="filter-task-status" className={styles.label}>
                状态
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
                <option value="SUCCEEDED">已完成</option>
                <option value="RUNNING">检索与分析中</option>
                <option value="QUEUED">排队中</option>
                <option value="DISPATCHED">准备中</option>
                <option value="FAILED">执行失败</option>
              </select>
            </div>
          </div>

          <h2 id="tasks-list-heading" className="sr-only">
            提问记录列表
          </h2>

          {effectiveList.status === 'loading' ? (
            <LoadingSkeleton label="正在加载提问记录..." rows={2} />
          ) : effectiveList.status === 'error' && effectiveList.error ? (
            <ErrorAlert
              error={effectiveList.error}
              onRetry={() => setListReloadTick((t) => t + 1)}
            />
          ) : effectiveList.data && effectiveList.data.items.length === 0 ? (
            statusFilter !== 'ALL' || operationFilter !== 'ALL' ? (
              <EmptyState
                title="没有符合当前筛选条件的提问记录"
                description="请尝试调整提问方式或状态筛选，或点击下方按钮清除筛选。"
                action={
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    data-testid="clear-task-filters-btn"
                    onClick={() => {
                      setOperationFilter('ALL');
                      setStatusFilter('ALL');
                      setPage(1);
                    }}
                  >
                    清除筛选
                  </button>
                }
              />
            ) : (
              <EmptyState
                title="还没有提问记录"
                description="在右侧选择知识库并输入问题，即可获取带原文出处的回答。"
              />
            )
          ) : effectiveList.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveList.data.items.map((task) => {
                  const kbLabels = task.knowledgeBaseIds.map((id) => kbNameMap.get(id) ?? '知识库');
                  return (
                    <article
                      key={task.id}
                      className={styles.itemCard}
                      data-testid={`task-card-${task.id}`}
                    >
                      <div className={styles.itemMain}>
                        <div className={styles.itemTitleRow}>
                          <TaskOperationBadge operation={task.operation} />
                          <TaskStatusBadge status={task.status} />
                          {task.executionMode === 'FAKE_AGENT_MOCK' ? (
                            <ExecutionModeBadge mode="FAKE_AGENT_MOCK" />
                          ) : null}
                        </div>
                        <h3 className={styles.itemTitle}>
                          <Link className={styles.taskTitleLink} to={`/spaces/${space.id}/tasks/${task.id}`}>
                            {task.input.question}
                          </Link>
                        </h3>
                        <p className={styles.itemMeta}>
                          搜索范围：{kbLabels.join('、')} ·{' '}
                          <span title={task.updatedAt}>{formatFriendlyTime(task.updatedAt)}</span>
                        </p>
                      </div>
                      <div className={styles.itemActions}>
                        <Link
                          to={`/spaces/${space.id}/tasks/${task.id}`}
                          className={styles.btnPrimary}
                        >
                          查看回答
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>

              {effectiveList.data.total > effectiveList.data.pageSize ? (
                <Pagination
                  page={effectiveList.data.page}
                  pageSize={effectiveList.data.pageSize}
                  total={effectiveList.data.total}
                  onPageChange={setPage}
                  onPageSizeChange={(nextSize) => {
                    setPageSize(nextSize);
                    setPage(1);
                  }}
                  ariaLabel="提问记录分页"
                />
              ) : null}
            </>
          ) : null}
        </section>

        <TaskLaunchForm
          space={space}
          knowledgeBases={knowledgeBases}
          sessions={sessions}
          initialQuestion={prefillQuestion}
          initialSelectedKbIds={initialSelectedKbIds}
          explicitScopeError={explicitScopeError}
          onTaskCreated={(task) => {
            setCreatedTaskNotice({ key: headKey, task });
            setListReloadTick((t) => t + 1);
          }}
        />
      </div>

      <TechnicalDetails
        title="技术详情"
        items={[{ label: '当前空间 ID', value: space.id }]}
      />
    </div>
  );
}
