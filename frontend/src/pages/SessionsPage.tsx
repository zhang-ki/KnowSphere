import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { Session, SessionListResponse, SessionStatus, Space } from '../api/types';
import { Pagination } from '../components/Pagination';
import { StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import { formatFriendlyTime } from '../utils/format';
import { parseExplicitKbParams } from '../utils/knowledgeBases';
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
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { api, persona, selectSpace } = useAppContext();

  const explicitKbParams = parseExplicitKbParams(searchParams);
  const hasExplicitKbParam = explicitKbParams.hasExplicitParam;
  const kbQuery = explicitKbParams.queryString;

  const [reloadTick, setReloadTick] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'ALL' | SessionStatus>('ACTIVE');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [listReloadTick, setListReloadTick] = useState(0);

  const [title, setTitle] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const createAbortRef = useRef<AbortController | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [mutatingSessionId, setMutatingSessionId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; error: PlatformApiError } | null>(
    null
  );
  const [actionNotice, setActionNotice] = useState<{
    key: string;
    text: string;
    sessionId?: string;
  } | null>(null);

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
    setEditingSessionId(null);
    setEditingTitle('');
    setMutatingSessionId(null);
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
  const scopedNotice = actionNotice && actionNotice.key === spaceKey ? actionNotice : null;

  const handleCreateSession = useCallback(
    async (e?: React.FormEvent<HTMLFormElement>) => {
      e?.preventDefault();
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
            title: e ? title.trim() : '新对话',
          },
          trimmedIdem || undefined,
          controller.signal
        );
        if (controller.signal.aborted || currentSpaceKeyRef.current !== keySnapshot) {
          return;
        }
        if (!e) {
          navigate(`/spaces/${spaceId}/sessions/${created.id}${kbQuery}`);
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已创建会话「${created.title}」`,
          sessionId: created.id,
        });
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
    [api, spaceId, spaceKey, title, idempotencyKey, creating, kbQuery, navigate]
  );

  const handleRenameSession = useCallback(
    async (e: React.FormEvent<HTMLFormElement>, session: Session) => {
      e.preventDefault();
      if (mutatingSessionId) return;
      const trimmed = editingTitle.trim();
      if (!trimmed) return;
      const keySnapshot = spaceKey;
      setMutatingSessionId(session.id);
      setActionError(null);
      setActionNotice(null);
      try {
        const updated = await api.updateSession(session.id, { title: trimmed });
        if (currentSpaceKeyRef.current !== keySnapshot) return;
        setEditingSessionId(null);
        setEditingTitle('');
        setActionNotice({
          key: keySnapshot,
          text: `已将会话重命名为「${updated.title}」`,
        });
        setListReloadTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentSpaceKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentSpaceKeyRef.current === keySnapshot) {
          setMutatingSessionId(null);
        }
      }
    },
    [api, editingTitle, mutatingSessionId, spaceKey]
  );

  const handleToggleSessionArchive = useCallback(
    async (session: Session, targetStatus: SessionStatus) => {
      if (mutatingSessionId) return;
      const keySnapshot = spaceKey;
      setMutatingSessionId(session.id);
      setActionError(null);
      setActionNotice(null);
      try {
        const updated = await api.updateSession(session.id, { status: targetStatus });
        if (currentSpaceKeyRef.current !== keySnapshot) return;
        if (editingSessionId === session.id) {
          setEditingSessionId(null);
          setEditingTitle('');
        }
        setActionNotice({
          key: keySnapshot,
          text:
            updated.status === 'ARCHIVED'
              ? `已归档会话「${updated.title}」，可在「已归档」列表中随时查看旧回答与引用。`
              : `已恢复会话「${updated.title}」。`,
        });
        setListReloadTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentSpaceKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentSpaceKeyRef.current === keySnapshot) {
          setMutatingSessionId(null);
        }
      }
    },
    [api, editingSessionId, mutatingSessionId, spaceKey]
  );

  if (effectiveSpace.status === 'loading') {
    return <LoadingSkeleton label="正在加载问答会话..." rows={3} />;
  }

  if (effectiveSpace.status === 'error' && effectiveSpace.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effectiveSpace.error} onRetry={() => setReloadTick((t) => t + 1)} />
        <div>
          <Link to="/spaces" className={styles.btnSecondary}>
            返回所有空间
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
          <h1 className={styles.pageTitle}>问答会话</h1>
          <p className={styles.pageSubtitle}>
            {space.name} · 选择已有会话继续追问，或新建主题会话。
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}`} className={styles.btnSecondary}>
            管理知识库
          </Link>
          <Link to={`/spaces/${space.id}/tasks${kbQuery}`} className={styles.btnSecondary}>
            提问记录
          </Link>
        </div>
      </div>

      {!canCreate ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="session-permission-readonly-notice"
        >
          {space.role === 'VIEWER'
            ? '你是当前空间的只读成员，暂不可新建会话或发起提问。'
            : '当前空间已归档，恢复后才可新建会话。'}
        </div>
      ) : null}

      {hasExplicitKbParam ? (
        <div
          className={explicitKbParams.invalidParamError ? styles.noticeWarning : styles.noticeInfo}
          role={explicitKbParams.invalidParamError ? 'alert' : 'status'}
          data-testid="sessions-preselected-kb-banner"
        >
          {canCreate && !explicitKbParams.invalidParamError && (
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={creating}
              onClick={() => void handleCreateSession()}
            >
              直接开始提问
            </button>
          )}
          <span>
            {explicitKbParams.invalidParamError
              ? explicitKbParams.invalidParamError
              : explicitKbParams.kbIds.length > 1
                ? `已预设来自链接的 ${explicitKbParams.kbIds.length} 个知识库，进入任意会话或新建会话后将默认选中。`
                : '已选好来源知识库，也可以继续下方的会话。'}
          </span>
          {' '}
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('kbId');
              setSearchParams(next, { replace: true });
            }}
          >
            取消预设
          </button>
        </div>
      ) : null}

      {scopedNotice ? (
        <div className={styles.noticeSuccess} role="status">
          {scopedNotice.text}
          {scopedNotice.sessionId ? (
            <>
              {' · '}
              <Link to={`/spaces/${space.id}/sessions/${scopedNotice.sessionId}${kbQuery}`}>
                立即进入提问 →
              </Link>
            </>
          ) : null}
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
                重试提交
              </button>
            ) : undefined
          }
        />
      ) : null}

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="sessions-list-heading">
          <div className={styles.pageHeader}>
            <h2 id="sessions-list-heading" className={styles.cardTitle}>
              {statusFilter === 'ACTIVE'
                ? '使用中的会话'
                : statusFilter === 'ARCHIVED'
                  ? '已归档会话'
                  : '全部会话'}
            </h2>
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
                <option value="ACTIVE">使用中</option>
                <option value="ARCHIVED">已归档</option>
                <option value="ALL">全部状态</option>
              </select>
            </div>
          </div>

          {effectiveList.status === 'loading' ? (
            <LoadingSkeleton label="正在加载会话列表..." rows={2} />
          ) : effectiveList.status === 'error' && effectiveList.error ? (
            <ErrorAlert
              error={effectiveList.error}
              onRetry={() => setListReloadTick((t) => t + 1)}
            />
          ) : effectiveList.data && effectiveList.data.items.length === 0 ? (
            <EmptyState
              title={statusFilter === 'ARCHIVED' ? '暂无已归档会话' : '还没有会话'}
              description={
                statusFilter === 'ARCHIVED'
                  ? '归档后的会话会集中显示在这里，随时可打开查看历史回答和引用。'
                  : canCreate
                    ? '在右侧创建一个会话主题，进入后即可勾选知识库开始提问。'
                    : '当前筛选条件下没有会话记录。'
              }
            />
          ) : effectiveList.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveList.data.items.map((session) => {
                  const isEditing = editingSessionId === session.id;
                  const isBusy = mutatingSessionId === session.id;
                  const isArchived = session.status === 'ARCHIVED';

                  return (
                    <article
                      key={session.id}
                      className={styles.itemCard}
                      data-testid={`session-card-${session.id}`}
                    >
                      <div className={styles.itemMain}>
                        {isEditing ? (
                          <form
                            className={styles.inlineInputRow}
                            onSubmit={(e) => void handleRenameSession(e, session)}
                            data-testid={`rename-session-form-${session.id}`}
                          >
                            <label htmlFor={`rename-session-${session.id}`} className="sr-only">
                              新会话标题
                            </label>
                            <input
                              id={`rename-session-${session.id}`}
                              type="text"
                              required
                              minLength={1}
                              maxLength={200}
                              className={styles.input}
                              data-testid={`rename-session-input-${session.id}`}
                              value={editingTitle}
                              disabled={isBusy}
                              onChange={(e) => setEditingTitle(e.target.value)}
                            />
                            <button
                              type="submit"
                              className={styles.btnPrimary}
                              data-testid={`rename-session-save-${session.id}`}
                              disabled={isBusy || !editingTitle.trim()}
                            >
                              {isBusy ? '保存中...' : '保存'}
                            </button>
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              disabled={isBusy}
                              onClick={() => {
                                setEditingSessionId(null);
                                setEditingTitle('');
                              }}
                            >
                              取消
                            </button>
                          </form>
                        ) : (
                          <div className={styles.itemTitleRow}>
                            <h3 className={styles.itemTitle}>
                              <Link to={`/spaces/${space.id}/sessions/${session.id}${kbQuery}`}>
                                {session.title}
                              </Link>
                            </h3>
                            {isArchived ? <StatusBadge status={session.status} /> : null}
                          </div>
                        )}
                        <p className={styles.itemMeta}>
                          {session.taskCount} 条提问 · 更新于{' '}
                          <span title={session.updatedAt}>{formatFriendlyTime(session.updatedAt)}</span>
                        </p>
                      </div>
                      <div className={styles.itemActions}>
                        <Link
                          to={`/spaces/${space.id}/sessions/${session.id}${kbQuery}`}
                          className={isArchived ? styles.btnSecondary : styles.btnPrimary}
                        >
                          {isArchived ? '查看记录' : '进入会话'}
                        </Link>
                        {canCreate && !isEditing ? (
                          isArchived ? (
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              data-testid={`restore-session-btn-${session.id}`}
                              disabled={Boolean(mutatingSessionId)}
                              onClick={() => void handleToggleSessionArchive(session, 'ACTIVE')}
                            >
                              {isBusy ? '处理中...' : '恢复'}
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                className={styles.btnSecondary}
                                data-testid={`rename-session-btn-${session.id}`}
                                disabled={Boolean(mutatingSessionId)}
                                onClick={() => {
                                  setEditingSessionId(session.id);
                                  setEditingTitle(session.title);
                                  setActionError(null);
                                }}
                              >
                                重命名
                              </button>
                              <button
                                type="button"
                                className={styles.btnSecondary}
                                data-testid={`archive-session-btn-${session.id}`}
                                disabled={Boolean(mutatingSessionId)}
                                onClick={() => void handleToggleSessionArchive(session, 'ARCHIVED')}
                              >
                                {isBusy ? '处理中...' : '归档'}
                              </button>
                            </>
                          )
                        ) : null}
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
                  ariaLabel="会话列表分页"
                />
              ) : null}
            </>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="create-session-heading">
          <h2 id="create-session-heading" className={styles.cardTitle}>
            新建会话
          </h2>
          <p className={styles.hint}>按主题组织你的问答与追问记录。</p>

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
                placeholder="例如：计网复习问答、版本改动排查"
                value={title}
                disabled={!canCreate || creating}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <details className={styles.advancedOptions}>
              <summary className={styles.linkBtn}>高级选项</summary>
              <div className={styles.advancedBody}>
                <div className={styles.field}>
                  <label htmlFor="session-idempotency-key" className={styles.label}>
                    请求幂等键（Idempotency-Key）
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
                      重新生成
                    </button>
                  </div>
                </div>
              </div>
            </details>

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

      <TechnicalDetails
        title="技术详情"
        items={[{ label: '当前空间 ID', value: space.id }]}
      />
    </div>
  );
}
