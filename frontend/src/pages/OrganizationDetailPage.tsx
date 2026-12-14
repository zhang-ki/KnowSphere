import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  createOrgInvitation,
  listOrgInvitations,
  type OrgInvitationItem,
} from '../api/authApi';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type { Organization, SpaceListResponse, SpaceStatus } from '../api/types';
import { Pagination } from '../components/Pagination';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { useAppContext } from '../context/AppContext';
import { formatFriendlyTime } from '../utils/format';
import styles from './Pages.module.css';

interface OrgDetailState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  organization: Organization | null;
  spaces: SpaceListResponse | null;
  error: PlatformApiError | null;
}

const INVITE_STATUS_LABELS: Record<string, string> = {
  PENDING: '等待对方注册加入',
  ACCEPTED: '已加入',
  REVOKED: '已撤销',
};

export function OrganizationDetailPage(): React.ReactElement {
  const { organizationId = '' } = useParams<{ organizationId: string }>();
  const { mode, api, persona, selectSpace } = useAppContext();

  const [statusFilter, setStatusFilter] = useState<'ALL' | SpaceStatus>('ACTIVE');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [reloadTick, setReloadTick] = useState(0);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteOrgRole, setInviteOrgRole] = useState<'MEMBER' | 'ADMIN'>('MEMBER');
  const [inviteSpaceId, setInviteSpaceId] = useState('');
  const [inviteSpaceRole, setInviteSpaceRole] = useState<'CONTRIBUTOR' | 'EDITOR' | 'VIEWER' | 'ADMIN'>('CONTRIBUTOR');
  const [inviting, setInviting] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);
  const [inviteErr, setInviteErr] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<OrgInvitationItem[]>([]);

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
    if (mode !== 'live' || !organizationId) {
      return;
    }
    listOrgInvitations(organizationId)
      .then((rows) => setInvitations(rows))
      .catch(() => {
        // Non-critical in read-only or mock states
      });
  }, [mode, organizationId, reloadTick]);

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteMsg(null);
    setInviteErr(null);
    if (!inviteEmail.trim()) {
      setInviteErr('请输入被邀请成员的邮箱');
      return;
    }
    setInviting(true);
    try {
      const created = await createOrgInvitation(organizationId, {
        email: inviteEmail.trim(),
        orgRole: inviteOrgRole,
        spaceId: inviteSpaceId || null,
        spaceRole: inviteSpaceId ? inviteSpaceRole : null,
      });
      setInviteEmail('');
      setInviteMsg(
        created.status === 'ACCEPTED'
          ? `已将 ${created.email} 加入组织`
          : `已向 ${created.email} 发送邀请，对方用该邮箱注册后将自动加入`
      );
      setInvitations((prev) => [created, ...prev]);
    } catch (err) {
      setInviteErr(toPlatformApiError(err).message);
    } finally {
      setInviting(false);
    }
  };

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
    return <LoadingSkeleton label="正在加载组织详情..." rows={3} />;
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
            {org.status !== 'ACTIVE' ? <StatusBadge status={org.status} /> : null}
          </div>
          <p className={styles.pageSubtitle}>
            组织标识：{org.slug} · 创建于{' '}
            <span title={org.createdAt}>{formatFriendlyTime(org.createdAt)}</span>
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link to={`/spaces?type=TEAM&organizationId=${org.id}`} className={styles.btnPrimary}>
            新建团队空间
          </Link>
          <Link to="/organizations" className={styles.btnSecondary}>
            返回组织列表
          </Link>
        </div>
      </div>

      <section className={styles.listStack} aria-labelledby="org-spaces-heading">
        <div className={styles.pageHeader}>
          <h2 id="org-spaces-heading" className={styles.cardTitle}>
            团队空间（{spaces.total}）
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
              <option value="ACTIVE">使用中</option>
              <option value="ARCHIVED">已归档</option>
            </select>
          </div>
        </div>

        {spaces.items.length === 0 ? (
          <EmptyState
            title="暂无团队空间"
            description="为该组织创建一个团队空间，成员即可协作管理知识库与提问。"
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
                      {space.status !== 'ACTIVE' ? <StatusBadge status={space.status} /> : null}
                    </div>
                  </div>
                  <div className={styles.itemActions}>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => selectSpace(space.id)}
                    >
                      切换到此空间
                    </button>
                    <Link to={`/spaces/${space.id}`} className={styles.btnPrimary}>
                      进入空间
                    </Link>
                    <Link to={`/spaces/${space.id}/members`} className={styles.btnSecondary}>
                      成员
                    </Link>
                  </div>
                </article>
              ))}
            </div>
            {spaces.total > spaces.pageSize ? (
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
            ) : null}
          </>
        )}
      </section>

      {mode === 'live' ? (
        <section className={styles.card} aria-label="邮箱邀请组织成员">
          <h2 className={styles.cardTitle}>邀请成员加入</h2>
          <form onSubmit={(e) => void handleSendInvite(e)} className={styles.form}>
            {inviteErr ? (
              <div className={styles.noticeWarning} role="alert">
                {inviteErr}
              </div>
            ) : null}
            {inviteMsg ? (
              <div className={styles.noticeSuccess} role="status">
                {inviteMsg}
              </div>
            ) : null}
            <div className={styles.filterBar}>
              <input
                type="email"
                required
                className={styles.input}
                placeholder="输入成员邮箱，例如 friend@qq.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
              <select
                aria-label="组织角色"
                className={styles.select}
                value={inviteOrgRole}
                onChange={(e) => setInviteOrgRole(e.target.value as 'MEMBER' | 'ADMIN')}
              >
                <option value="MEMBER">组织成员</option>
                <option value="ADMIN">组织管理员</option>
              </select>
              <select
                aria-label="同时加入团队空间"
                className={styles.select}
                value={inviteSpaceId}
                onChange={(e) => setInviteSpaceId(e.target.value)}
              >
                <option value="">仅加入组织</option>
                {spaces.items.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    同时加入：{sp.name}
                  </option>
                ))}
              </select>
              {inviteSpaceId ? (
                <select
                  aria-label="空间角色"
                  className={styles.select}
                  value={inviteSpaceRole}
                  onChange={(e) =>
                    setInviteSpaceRole(
                      e.target.value as 'CONTRIBUTOR' | 'EDITOR' | 'VIEWER' | 'ADMIN'
                    )
                  }
                >
                  <option value="CONTRIBUTOR">贡献者</option>
                  <option value="EDITOR">编辑者</option>
                  <option value="VIEWER">只读成员</option>
                  <option value="ADMIN">管理员</option>
                </select>
              ) : null}
              <button type="submit" className={styles.btnPrimary} disabled={inviting}>
                {inviting ? '发送中...' : '发送邀请'}
              </button>
            </div>
          </form>
          {invitations.length > 0 ? (
            <div className={styles.listStack}>
              {invitations.map((inv) => (
                <article className={styles.itemCard} key={inv.id}>
                  <div className={styles.itemMain}>
                    <strong>{inv.email}</strong>
                    <span className={styles.itemMeta}>
                      {inv.orgRole === 'ADMIN' ? '组织管理员' : '组织成员'} ·{' '}
                      {INVITE_STATUS_LABELS[inv.status] ?? inv.status}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className={styles.hint}>暂无邀请记录。</p>
          )}
        </section>
      ) : null}

      <TechnicalDetails
        title="技术详情"
        items={[
          { label: '组织 ID', value: org.id },
          { label: '短标识 Slug', value: org.slug },
          { label: '创建时间', value: org.createdAt, copyable: false },
          { label: '更新时间', value: org.updatedAt, copyable: false },
        ]}
      />
    </div>
  );
}
