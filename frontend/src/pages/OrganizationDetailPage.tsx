import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type { Organization, SpaceListResponse, SpaceStatus } from '../api/types';
import { Pagination } from '../components/Pagination';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

interface OrgDetailState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  organization: Organization | null;
  spaces: SpaceListResponse | null;
  error: PlatformApiError | null;
}

export function OrganizationDetailPage(): React.ReactElement {
  const { organizationId = '' } = useParams<{ organizationId: string }>();
  const { api, persona, selectSpace } = useAppContext();

  const [statusFilter, setStatusFilter] = useState<'ALL' | SpaceStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [reloadTick, setReloadTick] = useState(0);

  const requestKey = `${persona}:${organizationId}:${statusFilter}:${page}:${pageSize}:${reloadTick}`;
  const [state, setState] = useState<OrgDetailState>({
    key: requestKey,
    status: 'loading',
    organization: null,
    spaces: null,
    error: null,
  });

  const seqRef = useRef(0);
  const currentKeyRef = useRef(requestKey);
  currentKeyRef.current = requestKey;

  useEffect(() => {
    setPage(1);
  }, [organizationId]);

  useEffect(() => {
    const controller = new AbortController();
    seqRef.current += 1;
    const mySeq = seqRef.current;
    const keySnapshot = requestKey;

    setState({
      key: keySnapshot,
      status: 'loading',
      organization: null,
      spaces: null,
      error: null,
    });

    Promise.all([
      api.getOrganization(organizationId, controller.signal),
      api.listOrganizationSpaces(
        organizationId,
        {
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          page,
          pageSize,
        },
        controller.signal
      ),
    ])
      .then(([organization, spaces]) => {
        if (controller.signal.aborted || mySeq !== seqRef.current || currentKeyRef.current !== keySnapshot) {
          return;
        }
        setState({
          key: keySnapshot,
          status: 'ready',
          organization,
          spaces,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== seqRef.current) {
          return;
        }
        setState({
          key: keySnapshot,
          status: 'error',
          organization: null,
          spaces: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, organizationId, statusFilter, page, pageSize, requestKey]);

  const effective: OrgDetailState =
    state.key === requestKey
      ? state
      : { key: requestKey, status: 'loading', organization: null, spaces: null, error: null };

  if (effective.status === 'loading') {
    return <LoadingSkeleton label="正在加载组织详情与下属团队空间..." rows={3} />;
  }

  if (effective.status === 'error' && effective.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effective.error} onRetry={() => setReloadTick((t) => t + 1)} />
        <div>
          <Link to="/organizations" className={styles.btnSecondary}>
            返回组织列表
          </Link>
        </div>
      </div>
    );
  }

  const org = effective.organization;
  const spaces = effective.spaces;
  if (!org || !spaces) {
    return <EmptyState title="未找到组织" description="目标组织不可用。" />;
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{org.name}</h1>
            <StatusBadge status={org.status} />
          </div>
          <p className={styles.pageSubtitle}>
            slug: <code className={styles.mono}>{org.slug}</code> · ID:{' '}
            <code className={styles.mono}>{org.id}</code>
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link to="/organizations" className={styles.btnSecondary}>
            返回组织列表
          </Link>
          <Link to={`/spaces?type=TEAM&organizationId=${org.id}`} className={styles.btnPrimary}>
            在该组织创建团队空间
          </Link>
        </div>
      </div>

      <section className={styles.card} aria-labelledby="org-meta-heading">
        <h2 id="org-meta-heading" className={styles.cardTitle}>
          组织元数据
        </h2>
        <dl className={styles.metaList}>
          <div className={styles.metaItem}>
            <dt>组织 UUID</dt>
            <dd className={styles.mono}>{org.id}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>唯一标识 Slug</dt>
            <dd className={styles.mono}>{org.slug}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>创建时间</dt>
            <dd>{org.createdAt}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>更新时间</dt>
            <dd>{org.updatedAt}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.listStack} aria-labelledby="org-spaces-heading">
        <div className={styles.pageHeader}>
          <h2 id="org-spaces-heading" className={styles.cardTitle}>
            下属团队空间
          </h2>
          <div>
            <label htmlFor="org-space-status-filter" className="sr-only">
              按状态筛选团队空间
            </label>
            <select
              id="org-space-status-filter"
              className={styles.select}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | SpaceStatus);
                setPage(1);
              }}
            >
              <option value="ALL">全部状态</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
          </div>
        </div>

        {spaces.items.length === 0 ? (
          <EmptyState
            title="该组织下暂无可见团队空间"
            description="目前没有任何团队空间归属于该组织（或当前账号未被授予访问权限）。"
            action={
              <Link to={`/spaces?type=TEAM&organizationId=${org.id}`} className={styles.btnPrimary}>
                创建团队空间
              </Link>
            }
          />
        ) : (
          <>
            <div className={styles.listStack}>
              {spaces.items.map((space) => (
                <article className={styles.itemCard} key={space.id}>
                  <div className={styles.itemMain}>
                    <div className={styles.itemTitleRow}>
                      <h3 className={styles.itemTitle}>
                        <Link to={`/spaces/${space.id}`}>{space.name}</Link>
                      </h3>
                      <SpaceTypeBadge type={space.type} />
                      <RoleBadge role={space.role} />
                      <StatusBadge status={space.status} />
                    </div>
                    <p className={styles.itemMeta}>
                      空间 ID: <code className={styles.mono}>{space.id}</code>
                    </p>
                  </div>
                  <div className={styles.itemActions}>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => selectSpace(space.id)}
                    >
                      设为当前空间
                    </button>
                    <Link to={`/spaces/${space.id}`} className={styles.btnSecondary}>
                      详情
                    </Link>
                    <Link to={`/spaces/${space.id}/members`} className={styles.btnSecondary}>
                      成员管理
                    </Link>
                  </div>
                </article>
              ))}
            </div>
            <Pagination
              page={spaces.page}
              pageSize={spaces.pageSize}
              total={spaces.total}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              ariaLabel="组织下属空间分页"
            />
          </>
        )}
      </section>
    </div>
  );
}
