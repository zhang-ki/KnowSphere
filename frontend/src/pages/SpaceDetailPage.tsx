import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type {
  KnowledgeBase,
  KnowledgeBaseListResponse,
  KnowledgeBaseStatus,
  Space,
  SpaceMemberListResponse,
} from '../api/types';
import { Pagination } from '../components/Pagination';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import {
  canEditOrArchiveKnowledgeBase,
  canManageSpaceMembers,
  useAppContext,
} from '../context/AppContext';
import { formatFriendlyTime } from '../utils/format';
import styles from './Pages.module.css';

interface SpaceDetailState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  members: SpaceMemberListResponse | null;
  error: PlatformApiError | null;
}

interface KnowledgeBasesQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: KnowledgeBaseListResponse | null;
  error: PlatformApiError | null;
}

export function SpaceDetailPage(): React.ReactElement {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const { api, persona, actorState, selectSpace, refreshActor } = useAppContext();

  const [reloadTick, setReloadTick] = useState(0);
  const [mutatingSpace, setMutatingSpace] = useState(false);
  const [kbStatusFilter, setKbStatusFilter] = useState<'ALL' | KnowledgeBaseStatus>('ALL');
  const [kbPage, setKbPage] = useState(1);
  const [kbPageSize, setKbPageSize] = useState(20);
  const [kbReloadTick, setKbReloadTick] = useState(0);

  const [kbName, setKbName] = useState('');
  const [kbDescription, setKbDescription] = useState('');
  const [kbIdempotencyKey, setKbIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [creatingKb, setCreatingKb] = useState(false);
  const [mutatingKbId, setMutatingKbId] = useState<string | null>(null);
  const [kbActionError, setKbActionError] = useState<{
    key: string;
    error: PlatformApiError;
  } | null>(null);
  const [kbActionNotice, setKbActionNotice] = useState<{
    key: string;
    text: string;
    kbId?: string;
  } | null>(null);

  const requestKey = `${persona}:${spaceId}:${reloadTick}`;
  const kbBaseKey = `${persona}:${spaceId}:${kbStatusFilter}:${kbPage}:${kbPageSize}`;
  const kbQueryKey = `${kbBaseKey}:${kbReloadTick}`;

  const [state, setState] = useState<SpaceDetailState>({
    key: requestKey,
    status: 'loading',
    space: null,
    members: null,
    error: null,
  });

  const [kbState, setKbState] = useState<KnowledgeBasesQueryState>({
    key: kbQueryKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const seqRef = useRef(0);
  const kbSeqRef = useRef(0);
  const currentKeyRef = useRef(requestKey);
  currentKeyRef.current = requestKey;
  const currentKbKeyRef = useRef(kbQueryKey);
  currentKbKeyRef.current = kbQueryKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  useEffect(() => {
    setKbPage(1);
    setKbName('');
    setKbDescription('');
    setKbIdempotencyKey(generateIdempotencyKey());
  }, [spaceId, persona]);

  useEffect(() => {
    const controller = new AbortController();
    seqRef.current += 1;
    const mySeq = seqRef.current;
    const keySnapshot = requestKey;

    setState({
      key: keySnapshot,
      status: 'loading',
      space: null,
      members: null,
      error: null,
    });

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      api.listSpaceMembers(spaceId, { page: 1, pageSize: 5 }, controller.signal),
    ])
      .then(([space, members]) => {
        if (
          controller.signal.aborted ||
          mySeq !== seqRef.current ||
          currentKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setState({
          key: keySnapshot,
          status: 'ready',
          space,
          members,
          error: null,
        });
        if (space.status === 'ACTIVE') {
          selectSpaceRef.current(space.id);
        }
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== seqRef.current) {
          return;
        }
        setState({
          key: keySnapshot,
          status: 'error',
          space: null,
          members: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, requestKey]);

  useEffect(() => {
    const controller = new AbortController();
    kbSeqRef.current += 1;
    const mySeq = kbSeqRef.current;
    const keySnapshot = kbQueryKey;

    setKbState((prev) =>
      prev.key.startsWith(`${kbBaseKey}:`) && prev.status === 'ready'
        ? prev
        : {
            key: keySnapshot,
            status: 'loading',
            data: null,
            error: null,
          }
    );

    api
      .listKnowledgeBases(
        spaceId,
        {
          status: kbStatusFilter === 'ALL' ? undefined : kbStatusFilter,
          page: kbPage,
          pageSize: kbPageSize,
        },
        controller.signal
      )
      .then((res) => {
        if (
          controller.signal.aborted ||
          mySeq !== kbSeqRef.current ||
          currentKbKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setKbState({
          key: keySnapshot,
          status: 'ready',
          data: res,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== kbSeqRef.current) {
          return;
        }
        setKbState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, kbStatusFilter, kbPage, kbPageSize, kbBaseKey, kbQueryKey]);

  const effective: SpaceDetailState =
    state.key === requestKey
      ? state
      : { key: requestKey, status: 'loading', space: null, members: null, error: null };

  const effectiveKbs: KnowledgeBasesQueryState =
    kbState.key.startsWith(`${kbBaseKey}:`)
      ? kbState
      : { key: kbQueryKey, status: 'loading', data: null, error: null };

  const scopedKbError =
    kbActionError && kbActionError.key === requestKey ? kbActionError.error : null;
  const scopedKbNotice =
    kbActionNotice && kbActionNotice.key === requestKey ? kbActionNotice : null;

  const handleCreateKb = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (creatingKb) {
        return;
      }
      const keySnapshot = requestKey;
      setCreatingKb(true);
      setKbActionError(null);
      setKbActionNotice(null);

      try {
        const trimmedIdem = kbIdempotencyKey.trim();
        const created = await api.createKnowledgeBase(
          spaceId,
          {
            name: kbName.trim(),
            description: kbDescription.trim() || null,
          },
          trimmedIdem || undefined
        );
        if (currentKeyRef.current !== keySnapshot) {
          return;
        }
        setKbActionNotice({
          key: keySnapshot,
          text: `已创建知识库「${created.name}」`,
          kbId: created.id,
        });
        setKbName('');
        setKbDescription('');
        setKbIdempotencyKey(generateIdempotencyKey());
        setKbReloadTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentKeyRef.current === keySnapshot) {
          setKbActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentKeyRef.current === keySnapshot) {
          setCreatingKb(false);
        }
      }
    },
    [api, spaceId, requestKey, kbName, kbDescription, kbIdempotencyKey, creatingKb]
  );

  const handleToggleKbStatus = useCallback(
    async (kb: KnowledgeBase) => {
      if (mutatingKbId) {
        return;
      }
      const nextStatus: KnowledgeBaseStatus = kb.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
      const keySnapshot = requestKey;
      setMutatingKbId(kb.id);
      setKbActionError(null);
      setKbActionNotice(null);

      try {
        const updated = await api.updateKnowledgeBase(kb.id, { status: nextStatus });
        if (currentKeyRef.current !== keySnapshot) {
          return;
        }
        setKbActionNotice({
          key: keySnapshot,
          text:
            updated.status === 'ARCHIVED'
              ? `已归档知识库「${updated.name}」。`
              : `已恢复知识库「${updated.name}」。`,
        });
        setKbReloadTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentKeyRef.current === keySnapshot) {
          setKbActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentKeyRef.current === keySnapshot) {
          setMutatingKbId(null);
        }
      }
    },
    [api, requestKey, mutatingKbId]
  );

  const handleToggleSpaceStatus = useCallback(async () => {
    if (mutatingSpace || !effective.space || effective.space.type !== 'TEAM') {
      return;
    }
    const targetSpace = effective.space;
    const nextStatus = targetSpace.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    const keySnapshot = requestKey;
    setMutatingSpace(true);
    setKbActionError(null);
    setKbActionNotice(null);

    try {
      const updated = await api.updateSpace(targetSpace.id, { status: nextStatus });
      if (currentKeyRef.current !== keySnapshot) {
        return;
      }
      setState((prev) => (prev.key === keySnapshot ? { ...prev, space: updated } : prev));
      setKbActionNotice({
        key: keySnapshot,
        text:
          updated.status === 'ARCHIVED'
            ? `已归档团队空间「${updated.name}」，侧边栏已隐藏；可前往「所有空间 → 已归档」恢复。`
            : `已恢复团队空间「${updated.name}」。`,
      });
      await refreshActor();
    } catch (err) {
      if (!isAbortError(err) && currentKeyRef.current === keySnapshot) {
        setKbActionError({ key: keySnapshot, error: toPlatformApiError(err) });
      }
    } finally {
      if (currentKeyRef.current === keySnapshot) {
        setMutatingSpace(false);
      }
    }
  }, [api, effective.space, mutatingSpace, refreshActor, requestKey]);

  if (effective.status === 'loading') {
    return <LoadingSkeleton label="正在加载空间知识库..." rows={3} />;
  }

  if (effective.status === 'error' && effective.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effective.error} onRetry={() => setReloadTick((t) => t + 1)} />
        <div>
          <Link to="/spaces" className={styles.btnSecondary}>
            返回所有空间
          </Link>
        </div>
      </div>
    );
  }

  const space = effective.space;
  const members = effective.members;
  if (!space || !members) {
    return <EmptyState title="未找到空间" description="目标空间不可用。" />;
  }

  const orgName = space.organizationId
    ? actorState.data?.organizations.find((o) => o.id === space.organizationId)?.name ?? '团队组织'
    : null;

  const canManageKb = space.status === 'ACTIVE' && canEditOrArchiveKnowledgeBase(space.role);

  return (
    <div className={styles.page} data-testid={`space-detail-${space.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{space.name}</h1>
            <SpaceTypeBadge type={space.type} />
            <RoleBadge role={space.role} />
            {space.status !== 'ACTIVE' ? <StatusBadge status={space.status} /> : null}
          </div>
          <p className={styles.pageSubtitle}>
            {orgName ? (
              <>
                所属组织：<Link to={`/organizations/${space.organizationId}`}>{orgName}</Link> ·{' '}
              </>
            ) : (
              '个人独立空间 · '
            )}
            共 {members.total} 名成员 · 更新于{' '}
            <span title={space.updatedAt}>{formatFriendlyTime(space.updatedAt)}</span>
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}/sessions`} className={styles.btnPrimary}>
            开始提问
          </Link>
          <Link to={`/spaces/${space.id}/members`} className={styles.btnSecondary}>
            成员管理（{members.total}）
          </Link>
          {space.type === 'TEAM' && canManageSpaceMembers(space.role) ? (
            <button
              type="button"
              className={space.status === 'ACTIVE' ? styles.btnDanger : styles.btnSecondary}
              disabled={mutatingSpace}
              data-testid={
                space.status === 'ACTIVE' ? 'space-detail-archive-btn' : 'space-detail-restore-btn'
              }
              onClick={() => void handleToggleSpaceStatus()}
            >
              {mutatingSpace
                ? '处理中...'
                : space.status === 'ACTIVE'
                  ? '归档空间'
                  : '恢复空间'}
            </button>
          ) : null}
        </div>
      </div>

      {!canManageKb ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="kb-permission-readonly-notice"
        >
          {space.status === 'ARCHIVED'
            ? '当前空间已归档，无法新建或修改知识库。'
            : space.role === 'CONTRIBUTOR'
              ? '你可以向已有知识库添加资料，创建或管理知识库需要编辑者及以上权限。'
              : '你是当前空间的只读成员，仅可浏览知识库与历史回答。'}
        </div>
      ) : null}

      {scopedKbNotice ? (
        <div className={styles.noticeSuccess} role="status">
          {scopedKbNotice.text}
          {scopedKbNotice.kbId ? (
            <>
              {' · '}
              <Link to={`/spaces/${space.id}/knowledge-bases/${scopedKbNotice.kbId}`}>
                立即进入上传资料 →
              </Link>
            </>
          ) : null}
        </div>
      ) : null}

      {scopedKbError ? (
        <ErrorAlert
          error={scopedKbError}
          extraAction={
            scopedKbError.code === 'CONFLICT' ? (
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => {
                  setKbIdempotencyKey(generateIdempotencyKey());
                  setKbActionError(null);
                }}
              >
                重试提交
              </button>
            ) : undefined
          }
        />
      ) : null}

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="space-kb-directory-heading">
          <div className={styles.pageHeader}>
            <div>
              <h2 id="space-kb-directory-heading" className={styles.cardTitle}>
                知识库
              </h2>
              <p className={styles.pageSubtitle}>
                支持 PDF、DOCX、Markdown、网页与 Git 代码仓库，进入后可上传或同步资料。
              </p>
            </div>
            <div>
              <label htmlFor="filter-kb-status" className="sr-only">
                按知识库状态筛选
              </label>
              <select
                id="filter-kb-status"
                aria-label="按知识库状态筛选"
                className={styles.select}
                value={kbStatusFilter}
                onChange={(e) => {
                  setKbStatusFilter(e.target.value as 'ALL' | KnowledgeBaseStatus);
                  setKbPage(1);
                }}
              >
                <option value="ALL">全部状态</option>
                <option value="ACTIVE">使用中</option>
                <option value="ARCHIVED">已归档</option>
              </select>
            </div>
          </div>

          {effectiveKbs.status === 'loading' ? (
            <LoadingSkeleton label="正在加载知识库列表..." rows={2} />
          ) : effectiveKbs.status === 'error' && effectiveKbs.error ? (
            <ErrorAlert
              error={effectiveKbs.error}
              onRetry={() => setKbReloadTick((t) => t + 1)}
            />
          ) : effectiveKbs.data && effectiveKbs.data.items.length === 0 ? (
            <EmptyState
              title="还没有知识库"
              description={
                canManageKb
                  ? '在右侧创建一个知识库，然后上传文档或导入代码仓库即可开始提问。'
                  : '当前筛选条件下没有知识库。'
              }
            />
          ) : effectiveKbs.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveKbs.data.items.map((kb) => (
                  <article
                    key={kb.id}
                    className={styles.itemCard}
                    data-testid={`kb-card-${kb.id}`}
                  >
                    <div className={styles.itemMain}>
                      <div className={styles.itemTitleRow}>
                        <h3 className={styles.itemTitle}>
                          <Link to={`/spaces/${space.id}/knowledge-bases/${kb.id}`}>
                            {kb.name}
                          </Link>
                        </h3>
                        {kb.status !== 'ACTIVE' ? <StatusBadge status={kb.status} /> : null}
                      </div>
                      {kb.description ? (
                        <p className={styles.itemMeta}>{kb.description}</p>
                      ) : null}
                      <p className={styles.itemMeta}>
                        {kb.resourceCount} 份资料 · 更新于{' '}
                        <span title={kb.updatedAt}>{formatFriendlyTime(kb.updatedAt)}</span>
                      </p>
                    </div>

                    <div className={styles.itemActions}>
                      <Link
                        to={`/spaces/${space.id}/knowledge-bases/${kb.id}`}
                        className={styles.btnPrimary}
                      >
                        打开知识库
                      </Link>
                      {canManageKb ? (
                        <button
                          type="button"
                          className={styles.btnSecondary}
                          disabled={mutatingKbId === kb.id}
                          onClick={() => void handleToggleKbStatus(kb)}
                        >
                          {kb.status === 'ACTIVE' ? '归档' : '恢复'}
                        </button>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>

              {effectiveKbs.data.total > effectiveKbs.data.pageSize ? (
                <Pagination
                  page={effectiveKbs.data.page}
                  pageSize={effectiveKbs.data.pageSize}
                  total={effectiveKbs.data.total}
                  onPageChange={setKbPage}
                  onPageSizeChange={(nextSize) => {
                    setKbPageSize(nextSize);
                    setKbPage(1);
                  }}
                  ariaLabel="知识库列表分页"
                />
              ) : null}
            </>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="create-kb-heading">
          <h2 id="create-kb-heading" className={styles.cardTitle}>
            新建知识库
          </h2>
          <p className={styles.hint}>创建后即可上传文档或同步代码仓库。</p>

          <form className={styles.form} onSubmit={handleCreateKb}>
            <div className={styles.field}>
              <label htmlFor="kb-name-input" className={styles.label}>
                知识库名称
              </label>
              <input
                id="kb-name-input"
                name="name"
                type="text"
                required
                minLength={1}
                maxLength={120}
                className={styles.input}
                placeholder="例如：课程笔记、产品文档"
                value={kbName}
                disabled={!canManageKb || creatingKb}
                onChange={(e) => setKbName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="kb-description-input" className={styles.label}>
                简介（可选）
              </label>
              <textarea
                id="kb-description-input"
                name="description"
                rows={3}
                maxLength={2000}
                className={styles.input}
                placeholder="简要说明此知识库存放哪些资料..."
                value={kbDescription}
                disabled={!canManageKb || creatingKb}
                onChange={(e) => setKbDescription(e.target.value)}
              />
            </div>

            <details className={styles.advancedOptions}>
              <summary className={styles.linkBtn}>高级选项</summary>
              <div className={styles.advancedBody}>
                <div className={styles.field}>
                  <label htmlFor="kb-idempotency-key" className={styles.label}>
                    请求幂等键（Idempotency-Key）
                  </label>
                  <div className={styles.inlineInputRow}>
                    <input
                      id="kb-idempotency-key"
                      name="idempotencyKey"
                      type="text"
                      maxLength={128}
                      className={`${styles.input} ${styles.mono}`}
                      value={kbIdempotencyKey}
                      disabled={!canManageKb || creatingKb}
                      onChange={(e) => setKbIdempotencyKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      disabled={!canManageKb || creatingKb}
                      onClick={() => setKbIdempotencyKey(generateIdempotencyKey())}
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
              disabled={!canManageKb || creatingKb}
            >
              {creatingKb ? '创建中...' : '创建知识库'}
            </button>
          </form>
        </section>
      </div>

      <section className={styles.card} aria-labelledby="space-members-preview-heading">
        <div className={styles.pageHeader}>
          <h2 id="space-members-preview-heading" className={styles.cardTitle}>
            空间成员（{members.total}）
          </h2>
          <Link to={`/spaces/${space.id}/members`} className={styles.btnSecondary}>
            管理成员
          </Link>
        </div>
        {members.items.length === 0 ? (
          <EmptyState title="暂无成员" description="该空间目前没有返回成员列表。" />
        ) : (
          <ul className={styles.capabilityList}>
            {members.items.map((m) => (
              <li key={m.id} className={styles.capabilityItem}>
                <div className={styles.itemTitleRow}>
                  <strong>{m.displayName}</strong>
                  <RoleBadge role={m.role} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <TechnicalDetails
        title="技术详情"
        items={[
          { label: '空间 ID', value: space.id },
          { label: '所有者 ID', value: space.ownerUserId },
          { label: '所属组织 ID', value: space.organizationId },
          { label: '创建时间', value: space.createdAt, copyable: false },
          { label: '更新时间', value: space.updatedAt, copyable: false },
        ]}
      />
    </div>
  );
}
