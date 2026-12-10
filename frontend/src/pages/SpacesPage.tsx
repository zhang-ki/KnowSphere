import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { Space, SpaceListResponse, SpaceStatus, SpaceType } from '../api/types';
import { Pagination } from '../components/Pagination';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { canManageSpaceMembers, useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

interface SpacesQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: SpaceListResponse | null;
  error: PlatformApiError | null;
}

export function SpacesPage(): React.ReactElement {
  const { api, persona, actorState, activeSpaceId, selectSpace, refreshActor } = useAppContext();
  const [searchParams] = useSearchParams();

  const orgParam = searchParams.get('organizationId') ?? '';
  const typeParam = searchParams.get('type');

  const [typeFilter, setTypeFilter] = useState<'ALL' | SpaceType>(
    typeParam === 'PERSONAL' || typeParam === 'TEAM' ? typeParam : 'ALL'
  );
  const [orgFilter, setOrgFilter] = useState<string>(orgParam);
  const [statusFilter, setStatusFilter] = useState<'ALL' | SpaceStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [reloadTick, setReloadTick] = useState(0);

  const [spaceName, setSpaceName] = useState('');
  const [spaceType, setSpaceType] = useState<SpaceType>(
    typeParam === 'PERSONAL' ? 'PERSONAL' : 'TEAM'
  );
  const [selectedOrgId, setSelectedOrgId] = useState<string>(
    orgParam || actorState.data?.organizations[0]?.id || ''
  );
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<PlatformApiError | null>(null);
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);
  const [mutatingSpaceId, setMutatingSpaceId] = useState<string | null>(null);
  const [spaceActionNotice, setSpaceActionNotice] = useState<string | null>(null);
  const [spaceActionError, setSpaceActionError] = useState<PlatformApiError | null>(null);

  useEffect(() => {
    const nextTypeFilter: 'ALL' | SpaceType =
      typeParam === 'PERSONAL' || typeParam === 'TEAM' ? typeParam : 'ALL';
    setTypeFilter(nextTypeFilter);
    setOrgFilter(orgParam);
    setPage(1);
    if (typeParam === 'PERSONAL' || typeParam === 'TEAM') {
      setSpaceType(typeParam);
    }
    if (orgParam) {
      setSelectedOrgId(orgParam);
    }
  }, [orgParam, typeParam]);

  const requestKey = `${persona}:${typeFilter}:${orgFilter}:${statusFilter}:${page}:${pageSize}:${reloadTick}`;
  const [listState, setListState] = useState<SpacesQueryState>({
    key: requestKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const seqRef = useRef(0);
  const currentKeyRef = useRef(requestKey);
  currentKeyRef.current = requestKey;

  useEffect(() => {
    const controller = new AbortController();
    seqRef.current += 1;
    const mySeq = seqRef.current;
    const keySnapshot = requestKey;

    setListState({
      key: keySnapshot,
      status: 'loading',
      data: null,
      error: null,
    });

    api
      .listSpaces(
        {
          type: typeFilter === 'ALL' ? undefined : typeFilter,
          organizationId: orgFilter || undefined,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          page,
          pageSize,
        },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted || mySeq !== seqRef.current || currentKeyRef.current !== keySnapshot) {
          return;
        }
        setListState({
          key: keySnapshot,
          status: 'ready',
          data: res,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== seqRef.current) {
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
  }, [api, typeFilter, orgFilter, statusFilter, page, pageSize, requestKey]);

  const effectiveState: SpacesQueryState =
    listState.key === requestKey
      ? listState
      : { key: requestKey, status: 'loading', data: null, error: null };

  const organizations = actorState.data?.organizations ?? [];
  const orgNameMap = new Map(organizations.map((o) => [o.id, o.name]));

  useEffect(() => {
    if (!selectedOrgId && organizations[0]?.id) {
      setSelectedOrgId(organizations[0].id);
    }
  }, [organizations, selectedOrgId]);

  const handleCreateSpace = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setSubmitting(true);
      setSubmitError(null);
      setCreatedBanner(null);

      try {
        const trimmedKey = idempotencyKey.trim();
        const created = await api.createSpace(
          {
            name: spaceName.trim(),
            type: spaceType,
            organizationId: spaceType === 'TEAM' ? selectedOrgId || null : null,
          },
          trimmedKey || undefined
        );
        setCreatedBanner(`已创建${created.type === 'TEAM' ? '团队' : '个人'}空间「${created.name}」`);
        setSpaceName('');
        setIdempotencyKey(generateIdempotencyKey());
        setReloadTick((t) => t + 1);
        await refreshActor();
        selectSpace(created.id);
      } catch (err) {
        if (!isAbortError(err)) {
          setSubmitError(toPlatformApiError(err));
        }
      } finally {
        setSubmitting(false);
      }
    },
    [api, spaceName, spaceType, selectedOrgId, idempotencyKey, refreshActor, selectSpace]
  );

  const handleToggleSpaceStatus = useCallback(
    async (space: Space) => {
      if (mutatingSpaceId || space.type !== 'TEAM') {
        return;
      }
      const nextStatus: SpaceStatus = space.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
      setMutatingSpaceId(space.id);
      setSpaceActionError(null);
      setSpaceActionNotice(null);

      try {
        const updated = await api.updateSpace(space.id, { status: nextStatus });
        setSpaceActionNotice(
          updated.status === 'ARCHIVED'
            ? `已归档团队空间「${updated.name}」，可切换状态筛选为「已归档」查看或恢复。`
            : `已恢复团队空间「${updated.name}」。`
        );
        setReloadTick((t) => t + 1);
        await refreshActor();
      } catch (err) {
        if (!isAbortError(err)) {
          setSpaceActionError(toPlatformApiError(err));
        }
      } finally {
        setMutatingSpaceId(null);
      }
    },
    [api, mutatingSpaceId, refreshActor]
  );

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>所有空间</h1>
          <p className={styles.pageSubtitle}>
            管理你的个人与团队知识空间，不同空间之间的知识库和问答相互隔离。
          </p>
        </div>
      </div>

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="space-list-heading">
          <h2 id="space-list-heading" className={styles.cardTitle}>
            空间列表
          </h2>

          <div className={styles.filterBar} role="search" aria-label="空间列表筛选">
            <div className={styles.field}>
              <label htmlFor="filter-space-type" className={styles.label}>
                类型
              </label>
              <select
                id="filter-space-type"
                className={styles.select}
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as 'ALL' | SpaceType);
                  setPage(1);
                }}
              >
                <option value="ALL">全部类型</option>
                <option value="PERSONAL">个人空间</option>
                <option value="TEAM">团队空间</option>
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="filter-space-org" className={styles.label}>
                所属组织
              </label>
              <select
                id="filter-space-org"
                className={styles.select}
                value={orgFilter}
                onChange={(e) => {
                  setOrgFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部组织</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="filter-space-status" className={styles.label}>
                状态
              </label>
              <select
                id="filter-space-status"
                className={styles.select}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'ALL' | SpaceStatus);
                  setPage(1);
                }}
              >
                <option value="ALL">全部状态</option>
                <option value="ACTIVE">使用中</option>
                <option value="ARCHIVED">已归档</option>
              </select>
            </div>
          </div>

          {spaceActionNotice ? (
            <div className={styles.noticeSuccess} role="status" data-testid="space-action-notice">
              {spaceActionNotice}
            </div>
          ) : null}

          {spaceActionError ? <ErrorAlert error={spaceActionError} /> : null}

          {effectiveState.status === 'loading' ? (
            <LoadingSkeleton label="正在加载空间列表..." rows={3} />
          ) : effectiveState.status === 'error' && effectiveState.error ? (
            <ErrorAlert
              error={effectiveState.error}
              onRetry={() => setReloadTick((t) => t + 1)}
            />
          ) : effectiveState.data && effectiveState.data.items.length === 0 ? (
            <EmptyState
              title="没有符合条件的空间"
              description="调整上方筛选条件，或在右侧创建一个新空间。"
            />
          ) : effectiveState.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveState.data.items.map((space) => {
                  const isActive = space.id === activeSpaceId;
                  const orgLabel = space.organizationId
                    ? orgNameMap.get(space.organizationId) ?? '团队组织'
                    : '个人独立空间';

                  return (
                    <article
                      key={space.id}
                      data-testid={`space-card-${space.id}`}
                      className={
                        isActive ? `${styles.itemCard} ${styles.itemCardActive}` : styles.itemCard
                      }
                    >
                      <div className={styles.itemMain}>
                        <div className={styles.itemTitleRow}>
                          <h3 className={styles.itemTitle}>
                            <Link to={`/spaces/${space.id}`}>{space.name}</Link>
                          </h3>
                          <SpaceTypeBadge type={space.type} />
                          <RoleBadge role={space.role} />
                          {space.status !== 'ACTIVE' ? (
                            <StatusBadge status={space.status} />
                          ) : null}
                        </div>
                        <p className={styles.itemMeta}>归属：{orgLabel}</p>
                      </div>
                      <div className={styles.itemActions}>
                        {space.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            aria-pressed={isActive}
                            onClick={() => selectSpace(space.id)}
                          >
                            {isActive ? '当前空间' : '切换到此空间'}
                          </button>
                        ) : null}
                        <Link to={`/spaces/${space.id}`} className={styles.btnPrimary}>
                          进入空间
                        </Link>
                        <Link to={`/spaces/${space.id}/members`} className={styles.btnSecondary}>
                          成员
                        </Link>
                        {space.type === 'TEAM' && canManageSpaceMembers(space.role) ? (
                          <button
                            type="button"
                            className={
                              space.status === 'ACTIVE' ? styles.btnDanger : styles.btnSecondary
                            }
                            disabled={mutatingSpaceId === space.id}
                            data-testid={
                              space.status === 'ACTIVE'
                                ? `archive-space-${space.id}`
                                : `restore-space-${space.id}`
                            }
                            onClick={() => void handleToggleSpaceStatus(space)}
                          >
                            {mutatingSpaceId === space.id
                              ? '处理中...'
                              : space.status === 'ACTIVE'
                                ? '归档'
                                : '恢复'}
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>

              {effectiveState.data.total > effectiveState.data.pageSize ? (
                <Pagination
                  page={effectiveState.data.page}
                  pageSize={effectiveState.data.pageSize}
                  total={effectiveState.data.total}
                  onPageChange={setPage}
                  onPageSizeChange={(nextSize) => {
                    setPageSize(nextSize);
                    setPage(1);
                  }}
                  ariaLabel="空间列表分页"
                />
              ) : null}
            </>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="create-space-heading">
          <h2 id="create-space-heading" className={styles.cardTitle}>
            创建空间
          </h2>

          {createdBanner ? (
            <div className={styles.noticeSuccess} role="status">
              {createdBanner}
            </div>
          ) : null}

          {submitError ? (
            <ErrorAlert
              error={submitError}
              extraAction={
                submitError.code === 'CONFLICT' ? (
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() => {
                      setIdempotencyKey(generateIdempotencyKey());
                      setSubmitError(null);
                    }}
                  >
                    重试创建
                  </button>
                ) : undefined
              }
            />
          ) : null}

          <form className={styles.form} onSubmit={handleCreateSpace}>
            <div className={styles.field}>
              <label htmlFor="space-name" className={styles.label}>
                空间名称
              </label>
              <input
                id="space-name"
                name="name"
                type="text"
                required
                maxLength={120}
                className={styles.input}
                placeholder="例如：课程笔记、研发架构文档"
                value={spaceName}
                onChange={(e) => setSpaceName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="space-type" className={styles.label}>
                空间类型
              </label>
              <select
                id="space-type"
                name="type"
                className={styles.select}
                value={spaceType}
                onChange={(e) => setSpaceType(e.target.value as SpaceType)}
              >
                <option value="TEAM">团队空间</option>
                <option value="PERSONAL">个人空间</option>
              </select>
            </div>

            {spaceType === 'TEAM' ? (
              <div className={styles.field}>
                <label htmlFor="space-organization" className={styles.label}>
                  所属组织
                </label>
                <select
                  id="space-organization"
                  name="organizationId"
                  required
                  className={styles.select}
                  value={selectedOrgId}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                >
                  <option value="">请选择组织...</option>
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
                {organizations.length === 0 ? (
                  <p className={styles.hint}>
                    尚无可用组织，请先前往 <Link to="/organizations">组织管理</Link> 创建组织。
                  </p>
                ) : null}
              </div>
            ) : (
              <p className={styles.hint}>个人空间仅归属你本人，不关联任何组织。</p>
            )}

            <details className={styles.advancedOptions}>
              <summary className={styles.linkBtn}>高级选项</summary>
              <div className={styles.advancedBody}>
                <div className={styles.field}>
                  <label htmlFor="space-idempotency-key" className={styles.label}>
                    请求幂等键（Idempotency-Key）
                  </label>
                  <div className={styles.inlineInputRow}>
                    <input
                      id="space-idempotency-key"
                      name="idempotencyKey"
                      type="text"
                      maxLength={128}
                      className={`${styles.input} ${styles.mono}`}
                      value={idempotencyKey}
                      onChange={(e) => setIdempotencyKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.btnSecondary}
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
              disabled={submitting || (spaceType === 'TEAM' && !selectedOrgId)}
            >
              {submitting ? '创建中...' : '创建空间'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
