import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type {
  MembershipStatus,
  Space,
  SpaceMember,
  SpaceMemberListResponse,
  SpaceRole,
} from '../api/types';
import { Pagination } from '../components/Pagination';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { canManageSpaceMembers, useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

const ALL_ROLES: readonly { value: SpaceRole; label: string }[] = [
  { value: 'OWNER', label: '所有者' },
  { value: 'ADMIN', label: '管理员' },
  { value: 'EDITOR', label: '编辑者' },
  { value: 'CONTRIBUTOR', label: '贡献者' },
  { value: 'VIEWER', label: '只读成员' },
];

const ROLE_LABEL_MAP: Record<SpaceRole, string> = {
  OWNER: '所有者',
  ADMIN: '管理员',
  EDITOR: '编辑者',
  CONTRIBUTOR: '贡献者',
  VIEWER: '只读成员',
};

interface SpaceHeadState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  error: PlatformApiError | null;
}

interface MembersQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: SpaceMemberListResponse | null;
  error: PlatformApiError | null;
}

export function SpaceMembersPage(): React.ReactElement {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const { api, mode, persona, mockDirectoryUsers, selectSpace, refreshActor } = useAppContext();

  const [statusFilter, setStatusFilter] = useState<'ALL' | MembershipStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [spaceReloadTick, setSpaceReloadTick] = useState(0);
  const [spaceRefreshTick, setSpaceRefreshTick] = useState(0);
  const [membersReloadTick, setMembersReloadTick] = useState(0);

  const spaceKey = `${persona}:${spaceId}:${spaceReloadTick}`;
  const membersBaseKey = `${persona}:${spaceId}:${statusFilter}:${page}:${pageSize}`;
  const membersKey = `${membersBaseKey}:${membersReloadTick}`;

  const [spaceState, setSpaceState] = useState<SpaceHeadState>({
    key: spaceKey,
    status: 'loading',
    space: null,
    error: null,
  });

  const [membersState, setMembersState] = useState<MembersQueryState>({
    key: membersKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const [draftRoles, setDraftRoles] = useState<Record<string, SpaceRole>>({});
  const [mutatingUserId, setMutatingUserId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; error: PlatformApiError } | null>(
    null
  );
  const [actionNotice, setActionNotice] = useState<{ key: string; text: string } | null>(null);

  const [newUserId, setNewUserId] = useState('');
  const [newRole, setNewRole] = useState<SpaceRole>('VIEWER');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [adding, setAdding] = useState(false);

  const spaceSeqRef = useRef(0);
  const membersSeqRef = useRef(0);
  const currentSpaceKeyRef = useRef(spaceKey);
  currentSpaceKeyRef.current = spaceKey;
  const currentMembersKeyRef = useRef(membersKey);
  currentMembersKeyRef.current = membersKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  useEffect(() => {
    setPage(1);
    setDraftRoles({});
  }, [spaceId, persona]);

  useEffect(() => {
    const controller = new AbortController();
    spaceSeqRef.current += 1;
    const mySeq = spaceSeqRef.current;
    const keySnapshot = spaceKey;

    setSpaceState((prev) =>
      prev.key === keySnapshot && prev.status === 'ready'
        ? prev
        : {
            key: keySnapshot,
            status: 'loading',
            space: null,
            error: null,
          }
    );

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
        setSpaceState({
          key: keySnapshot,
          status: 'ready',
          space,
          error: null,
        });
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
  }, [api, spaceId, spaceKey, spaceRefreshTick]);

  useEffect(() => {
    const controller = new AbortController();
    membersSeqRef.current += 1;
    const mySeq = membersSeqRef.current;
    const keySnapshot = membersKey;

    setMembersState((prev) =>
      prev.key.startsWith(`${membersBaseKey}:`) && prev.status === 'ready'
        ? prev
        : {
            key: keySnapshot,
            status: 'loading',
            data: null,
            error: null,
          }
    );

    api
      .listSpaceMembers(
        spaceId,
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
          mySeq !== membersSeqRef.current ||
          currentMembersKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setMembersState({
          key: keySnapshot,
          status: 'ready',
          data: res,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== membersSeqRef.current) {
          return;
        }
        setMembersState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, statusFilter, page, pageSize, membersBaseKey, membersKey]);

  const effectiveSpace: SpaceHeadState =
    spaceState.key === spaceKey
      ? spaceState
      : { key: spaceKey, status: 'loading', space: null, error: null };

  const effectiveMembers: MembersQueryState =
    membersState.key.startsWith(`${membersBaseKey}:`)
      ? membersState
      : { key: membersKey, status: 'loading', data: null, error: null };

  const scopedError = actionError && actionError.key === spaceKey ? actionError.error : null;
  const scopedNotice = actionNotice && actionNotice.key === spaceKey ? actionNotice.text : null;

  const handleAddMember = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const targetSpaceId = spaceId;
      const keySnapshot = spaceKey;
      setAdding(true);
      setActionError(null);
      setActionNotice(null);

      try {
        const trimmedKey = idempotencyKey.trim();
        const added = await api.addSpaceMember(
          targetSpaceId,
          {
            userId: newUserId.trim(),
            role: newRole,
          },
          trimmedKey || undefined
        );
        if (currentSpaceKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已添加成员「${added.displayName}」（${ROLE_LABEL_MAP[added.role]}）`,
        });
        setNewUserId('');
        setIdempotencyKey(generateIdempotencyKey());
        setMembersReloadTick((t) => t + 1);
        setSpaceRefreshTick((t) => t + 1);
        void refreshActor();
      } catch (err) {
        if (!isAbortError(err) && currentSpaceKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentSpaceKeyRef.current === keySnapshot) {
          setAdding(false);
        }
      }
    },
    [api, spaceId, spaceKey, newUserId, newRole, idempotencyKey, refreshActor]
  );

  const handleUpdateRole = useCallback(
    async (member: SpaceMember, targetRole: SpaceRole) => {
      const keySnapshot = spaceKey;
      setMutatingUserId(member.userId);
      setActionError(null);
      setActionNotice(null);
      try {
        const updated = await api.updateSpaceMember(spaceId, member.userId, { role: targetRole });
        if (currentSpaceKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已将「${updated.displayName}」的角色更新为 ${ROLE_LABEL_MAP[updated.role]}`,
        });
        setMembersReloadTick((t) => t + 1);
        setSpaceRefreshTick((t) => t + 1);
        void refreshActor();
      } catch (err) {
        if (!isAbortError(err) && currentSpaceKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentSpaceKeyRef.current === keySnapshot) {
          setMutatingUserId(null);
        }
      }
    },
    [api, spaceId, spaceKey, refreshActor]
  );

  const handleRemoveMember = useCallback(
    async (member: SpaceMember) => {
      const keySnapshot = spaceKey;
      setMutatingUserId(member.userId);
      setActionError(null);
      setActionNotice(null);
      try {
        const updated = await api.updateSpaceMember(spaceId, member.userId, { status: 'REMOVED' });
        if (currentSpaceKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已移除成员「${updated.displayName}」`,
        });
        setMembersReloadTick((t) => t + 1);
        setSpaceRefreshTick((t) => t + 1);
        void refreshActor();
      } catch (err) {
        if (!isAbortError(err) && currentSpaceKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentSpaceKeyRef.current === keySnapshot) {
          setMutatingUserId(null);
        }
      }
    },
    [api, spaceId, spaceKey, refreshActor]
  );

  if (effectiveSpace.status === 'loading') {
    return <LoadingSkeleton label="正在加载成员列表..." rows={3} />;
  }

  if (effectiveSpace.status === 'error' && effectiveSpace.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effectiveSpace.error} onRetry={() => setSpaceReloadTick((t) => t + 1)} />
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
    return <EmptyState title="未找到空间" description="无法获取空间信息。" />;
  }

  const canManage = canManageSpaceMembers(space.role);
  const isPersonal = space.type === 'PERSONAL';

  return (
    <div className={styles.page} data-testid={`space-members-${space.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{space.name} · 成员管理</h1>
            <SpaceTypeBadge type={space.type} />
            <RoleBadge role={space.role} />
          </div>
          <p className={styles.pageSubtitle}>管理空间成员及访问权限。</p>
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}`} className={styles.btnSecondary}>
            返回知识库
          </Link>
          <Link to="/spaces" className={styles.btnSecondary}>
            所有空间
          </Link>
        </div>
      </div>

      {!canManage ? (
        <div className={styles.noticeWarning} role="status" data-testid="permission-readonly-notice">
          你当前的角色为 <strong>{ROLE_LABEL_MAP[space.role]}</strong>，仅空间所有者与管理员可以添加或调整成员权限。
        </div>
      ) : null}

      {isPersonal ? (
        <div className={styles.noticeInfo} role="status">
          个人空间仅归属所有者本人，不支持添加其他协作成员。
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
                重试提交
              </button>
            ) : undefined
          }
        />
      ) : null}

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="members-table-heading">
          <div className={styles.pageHeader}>
            <h2 id="members-table-heading" className={styles.cardTitle}>
              成员列表
            </h2>
            <div>
              <label htmlFor="filter-member-status" className="sr-only">
                按成员状态筛选
              </label>
              <select
                id="filter-member-status"
                className={styles.select}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'ALL' | MembershipStatus);
                  setPage(1);
                }}
              >
                <option value="ALL">全部状态</option>
                <option value="ACTIVE">使用中</option>
                <option value="INVITED">已邀请</option>
                <option value="REMOVED">已移除</option>
              </select>
            </div>
          </div>

          {effectiveMembers.status === 'loading' ? (
            <LoadingSkeleton label="正在加载成员列表..." rows={3} />
          ) : effectiveMembers.status === 'error' && effectiveMembers.error ? (
            <ErrorAlert
              error={effectiveMembers.error}
              onRetry={() => setMembersReloadTick((t) => t + 1)}
            />
          ) : effectiveMembers.data && effectiveMembers.data.items.length === 0 ? (
            <EmptyState
              title="没有符合条件的成员"
              description="调整上方状态筛选，或在右侧添加新成员。"
            />
          ) : effectiveMembers.data ? (
            <>
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="空间成员列表">
                  <thead>
                    <tr>
                      <th scope="col">成员</th>
                      <th scope="col">角色</th>
                      <th scope="col">状态</th>
                      <th scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {effectiveMembers.data.items.map((member) => {
                      const draftRole = draftRoles[member.userId] ?? member.role;
                      const isRowDisabled =
                        !canManage ||
                        isPersonal ||
                        mutatingUserId === member.userId ||
                        member.status === 'REMOVED';

                      return (
                        <tr key={member.id} data-testid={`member-row-${member.userId}`}>
                          <td>
                            <div>
                              <strong>{member.displayName}</strong>
                            </div>
                            <div className={styles.hint}>{member.email ?? '未绑定邮箱'}</div>
                          </td>
                          <td>
                            <RoleBadge role={member.role} />
                          </td>
                          <td>
                            <StatusBadge status={member.status} />
                          </td>
                          <td>
                            <div className={styles.rowActions}>
                              <label htmlFor={`role-select-${member.userId}`} className="sr-only">
                                修改 {member.displayName} 的角色
                              </label>
                              <select
                                id={`role-select-${member.userId}`}
                                aria-label={`修改 ${member.displayName} 的角色`}
                                className={styles.select}
                                style={{ width: 'auto' }}
                                value={draftRole}
                                disabled={isRowDisabled}
                                onChange={(e) =>
                                  setDraftRoles((prev) => ({
                                    ...prev,
                                    [member.userId]: e.target.value as SpaceRole,
                                  }))
                                }
                              >
                                {ALL_ROLES.map((r) => (
                                  <option key={r.value} value={r.value}>
                                    {r.label}
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                className={styles.btnSecondary}
                                disabled={isRowDisabled || draftRole === member.role}
                                onClick={() => void handleUpdateRole(member, draftRole)}
                              >
                                保存角色
                              </button>

                              <button
                                type="button"
                                className={styles.btnDanger}
                                disabled={isRowDisabled}
                                onClick={() => void handleRemoveMember(member)}
                              >
                                移除
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {effectiveMembers.data.total > effectiveMembers.data.pageSize ? (
                <Pagination
                  page={effectiveMembers.data.page}
                  pageSize={effectiveMembers.data.pageSize}
                  total={effectiveMembers.data.total}
                  onPageChange={setPage}
                  onPageSizeChange={(nextSize) => {
                    setPageSize(nextSize);
                    setPage(1);
                  }}
                  ariaLabel="成员列表分页"
                />
              ) : null}
            </>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="add-member-heading">
          <h2 id="add-member-heading" className={styles.cardTitle}>
            添加成员
          </h2>

          <form className={styles.form} onSubmit={handleAddMember}>
            {mode === 'mock' && mockDirectoryUsers.length > 0 ? (
              <div className={styles.field}>
                <label htmlFor="mock-directory-picker" className={styles.label}>
                  选择演示用户（可选）
                </label>
                <select
                  id="mock-directory-picker"
                  className={styles.select}
                  value=""
                  disabled={!canManage || isPersonal}
                  onChange={(e) => {
                    if (e.target.value) {
                      setNewUserId(e.target.value);
                    }
                  }}
                >
                  <option value="">快速选择演示成员...</option>
                  {mockDirectoryUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName}（{u.email ?? '未设置邮箱'}）
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className={styles.field}>
              {space.organizationId && (
                <p className={styles.hint}>
                  不知道成员账号 ID？可前往 <Link to={`/organizations/${space.organizationId}`}>组织管理</Link>，通过邮箱邀请并选择本空间。
                </p>
              )}
              <label htmlFor="member-user-id" className={styles.label}>
                成员账号 ID
              </label>
              <input
                id="member-user-id"
                name="userId"
                type="text"
                required
                className={`${styles.input} ${styles.mono}`}
                placeholder="输入成员用户 ID"
                value={newUserId}
                disabled={!canManage || isPersonal}
                onChange={(e) => setNewUserId(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="member-role" className={styles.label}>
                分配角色
              </label>
              <select
                id="member-role"
                name="role"
                className={styles.select}
                value={newRole}
                disabled={!canManage || isPersonal}
                onChange={(e) => setNewRole(e.target.value as SpaceRole)}
              >
                {ALL_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <details className={styles.advancedOptions}>
              <summary className={styles.linkBtn}>高级选项</summary>
              <div className={styles.advancedBody}>
                <div className={styles.field}>
                  <label htmlFor="member-idempotency-key" className={styles.label}>
                    请求幂等键（Idempotency-Key）
                  </label>
                  <div className={styles.inlineInputRow}>
                    <input
                      id="member-idempotency-key"
                      name="idempotencyKey"
                      type="text"
                      maxLength={128}
                      className={`${styles.input} ${styles.mono}`}
                      value={idempotencyKey}
                      disabled={!canManage || isPersonal}
                      onChange={(e) => setIdempotencyKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      disabled={!canManage || isPersonal}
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
              disabled={!canManage || isPersonal || adding}
            >
              {adding ? '添加中...' : '添加成员'}
            </button>
          </form>
        </section>
      </div>

      <TechnicalDetails
        title="技术详情"
        items={[{ label: '空间 ID', value: space.id }]}
      />
    </div>
  );
}
