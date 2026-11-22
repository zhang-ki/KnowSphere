import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { SessionListResponse, SessionStatus, Space } from '../api/types';
import { Pagination } from '../components/Pagination';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

interface SpaceQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  error: PlatformApiError | null;
}

interface SessionsQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: SessionListResponse | null;
  error: PlatformApiError | null;
}

export function SessionsPage(): React.ReactElement {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const { api, persona, selectSpace } = useAppContext();

  const [reloadTick, setReloadTick] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'ALL' | SessionStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [listReloadTick, setListReloadTick] = useState(0);

  const [title, setTitle] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const createAbortRef = useRef<AbortController | null>(null);
  const [actionError, setActionError] = useState<{ key: string; error: PlatformApiError } | null>(
    null
  );
  const [actionNotice, setActionNotice] = useState<{ key: string; text: string } | null>(null);

  const spaceKey = `${persona}:${spaceId}:${reloadTick}`;
  const listBaseKey = `${persona}:${spaceId}:${statusFilter}:${page}:${pageSize}`;
  const listKey = `${listBaseKey}:${listReloadTick}`;

  const [spaceState, setSpaceState] = useState<SpaceQueryState>({
    key: spaceKey,
    status: 'loading',
    space: null,
    error: null,
  });

  const [listState, setListState] = useState<SessionsQueryState>({
    key: listKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const spaceSeqRef = useRef(0);
  const listSeqRef = useRef(0);
  const currentSpaceKeyRef = useRef(spaceKey);
  currentSpaceKeyRef.current = spaceKey;
  const currentListKeyRef = useRef(listKey);
  currentListKeyRef.current = listKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  useEffect(() => {
    createAbortRef.current?.abort();
    creatingRef.current = false;
    setCreating(false);
    setPage(1);
    setTitle('');
    setIdempotencyKey(generateIdempotencyKey());
    setActionError(null);
    setActionNotice(null);
  }, [spaceId, persona]);

  useEffect(() => {
    return () => {
      createAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    spaceSeqRef.current += 1;
    const mySeq = spaceSeqRef.current;
    const keySnapshot = spaceKey;

    setSpaceState({
      key: keySnapshot,
      status: 'loading',
      space: null,
      error: null,
    });

    api
      .getSpace(spaceId, controller.signal)
      .then((space) => {
        if (
          controller.signal.aborted ||
          mySeq !== spaceSeqRef.current ||
          currentSpaceKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setSpaceState({ key: keySnapshot, status: 'ready', space, error: null });
        selectSpaceRef.current(space.id);
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== spaceSeqRef.current) {
          return;
        }
        setSpaceState({
          key: keySnapshot,
          status: 'error',
          space: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, spaceKey]);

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
      .listSessions(
        {
          spaceId,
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
  }, [api, spaceId, statusFilter, page, pageSize, listBaseKey, listKey]);

  const effectiveSpace: SpaceQueryState =
    spaceState.key === spaceKey
      ? spaceState
      : { key: spaceKey, status: 'loading', space: null, error: null };

  const effectiveList: SessionsQueryState =
    listState.key.startsWith(`${listBaseKey}:`)
      ? listState
      : { key: listKey, status: 'loading', data: null, error: null };

  const scopedError = actionError && actionError.key === spaceKey ? actionError.error : null;
  const scopedNotice = actionNotice && actionNotice.key === spaceKey ? actionNotice.text : null;

  const handleCreateSession = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (creatingRef.current || creating) {
        return;
      }
      const keySnapshot = spaceKey;
      const controller = new AbortController();
      createAbortRef.current = controller;
      creatingRef.current = true;
      setCreating(true);
      setActionError(null);
      setActionNotice(null);

      try {
        const trimmedIdem = idempotencyKey.trim();
        const created = await api.createSession(
          {
            spaceId,
            title: title.trim(),
          },
          trimmedIdem || undefined,
          controller.signal
        );
        if (controller.signal.aborted || currentSpaceKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({ key: keySnapshot, text: `已创建会话「${created.title}」` });
        setTitle('');
        setIdempotencyKey(generateIdempotencyKey());
        setListReloadTick((t) => t + 1);
      } catch (err) {
        if (
          !isAbortError(err) &&
          !controller.signal.aborted &&
          currentSpaceKeyRef.current === keySnapshot
        ) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        creatingRef.current = false;
        if (currentSpaceKeyRef.current === keySnapshot) {
          setCreating(false);
        }
      }
    },
    [api, spaceId, spaceKey, title, idempotencyKey, creating]
  );

  if (effectiveSpace.status === 'loading') {
    return <LoadingSkeleton label="正在加载空间会话工作台..." rows={3} />;
  }

  if (effectiveSpace.status === 'error' && effectiveSpace.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effectiveSpace.error} onRetry={() => setReloadTick((t) => t + 1)} />
        <div>
          <Link to="/spaces" className={styles.btnSecondary}>
            返回空间列表
          </Link>
        </div>
      </div>
    );
  }

  const space = effectiveSpace.space;
  if (!space) {
    return <EmptyState title="未找到空间" description="目标空间不可用。" />;
  }

  const canCreate = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';

  return (
    <div className={styles.page} data-testid={`space-sessions-${space.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{space.name} — 问答与调查会话</h1>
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
          <Link to={`/spaces/${space.id}/tasks`} className={styles.btnPrimary}>
            查看空间任务列表
          </Link>
        </div>
      </div>

      {!canCreate ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="session-permission-readonly-notice"
        >
          当前您在此空间的角色为 <strong>{space.role}</strong>。
          {space.role === 'VIEWER'
            ? 'VIEWER 角色为只读权限，不可创建会话或发起任务（受服务端 RBAC 403 控制）。'
            : '当前空间已归档，不可创建新会话。'}
        </div>
      ) : null}

      {scopedNotice ? (
        <div className={styles.noticeSuccess} role="status">
          {scopedNotice}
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
                  setActionError(null);
                }}
              >
                生成新 Idempotency-Key
              </button>
            ) : undefined
          }
        />
      ) : null}

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="sessions-list-heading">
          <div className={styles.pageHeader}>
            <div>
              <h2 id="sessions-list-heading" className={styles.cardTitle}>
                会话列表
              </h2>
              <p className={styles.pageSubtitle}>
                按空间隔离的问答/调查会话容器，进入会话可发起任务并查看关联任务历史。
              </p>
            </div>
            <div>
              <label htmlFor="filter-session-status" className="sr-only">
                按会话状态筛选
              </label>
              <select
                id="filter-session-status"
                aria-label="按会话状态筛选"
                className={styles.select}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'ALL' | SessionStatus);
                  setPage(1);
                }}
              >
                <option value="ALL">全部会话状态</option>
                <option value="ACTIVE">ACTIVE（活跃）</option>
                <option value="ARCHIVED">ARCHIVED（已归档）</option>
              </select>
            </div>
          </div>

          {effectiveList.status === 'loading' ? (
            <LoadingSkeleton label="正在加载空间会话列表..." rows={2} />
          ) : effectiveList.status === 'error' && effectiveList.error ? (
            <ErrorAlert
              error={effectiveList.error}
              onRetry={() => setListReloadTick((t) => t + 1)}
            />
          ) : effectiveList.data && effectiveList.data.items.length === 0 ? (
            <EmptyState
              title="当前空间暂无会话"
              description={
                canCreate
                  ? '可通过右侧“新建会话”表单创建第一个问答/调查会话。'
                  : '当前筛选条件下没有会话记录。'
              }
            />
          ) : effectiveList.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveList.data.items.map((session) => (
                  <article
                    key={session.id}
                    className={styles.itemCard}
                    data-testid={`session-card-${session.id}`}
                  >
                    <div className={styles.itemMain}>
                      <div className={styles.itemTitleRow}>
                        <h3 className={styles.itemTitle}>
                          <Link to={`/spaces/${space.id}/sessions/${session.id}`}>
                            {session.title}
                          </Link>
                        </h3>
                        <StatusBadge status={session.status} />
                        <span className={styles.itemMeta}>
                          任务数量：<strong>{session.taskCount}</strong>
                        </span>
                      </div>
                      <p className={styles.itemMeta}>
                        会话 UUID: <code className={styles.mono}>{session.id}</code> · 更新时间:{' '}
                        {session.updatedAt}
                      </p>
                    </div>
                    <div className={styles.itemActions}>
                      <Link
                        to={`/spaces/${space.id}/sessions/${session.id}`}
                        className={styles.btnPrimary}
                      >
                        进入会话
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
                ariaLabel="会话列表分页"
              />
            </>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="create-session-heading">
          <h2 id="create-session-heading" className={styles.cardTitle}>
            新建会话
          </h2>
          <p className={styles.hint}>
            会话归属当前空间（<code>{space.name}</code>），支持 <code>Idempotency-Key</code> 防重复提交。
          </p>

          <form className={styles.form} onSubmit={handleCreateSession}>
            <div className={styles.field}>
              <label htmlFor="session-title-input" className={styles.label}>
                会话标题
              </label>
              <input
                id="session-title-input"
                name="title"
                type="text"
                required
                minLength={1}
                maxLength={200}
                className={styles.input}
                placeholder="例如：2026 Q4 市场趋势专题研判"
                value={title}
                disabled={!canCreate || creating}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="session-idempotency-key" className={styles.label}>
                Idempotency-Key（幂等键）
              </label>
              <div className={styles.inlineInputRow}>
                <input
                  id="session-idempotency-key"
                  name="idempotencyKey"
                  type="text"
                  maxLength={128}
                  className={`${styles.input} ${styles.mono}`}
                  value={idempotencyKey}
                  disabled={!canCreate || creating}
                  onChange={(e) => setIdempotencyKey(e.target.value)}
                />
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={!canCreate || creating}
                  onClick={() => setIdempotencyKey(generateIdempotencyKey())}
                >
                  生成新 Key
                </button>
              </div>
            </div>

            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canCreate || creating}
            >
              {creating ? '创建中...' : '创建会话'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
