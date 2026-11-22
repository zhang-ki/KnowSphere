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
  SpaceRole,
} from '../api/types';
import { Pagination } from '../components/Pagination';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import {
  canEditOrArchiveKnowledgeBase,
  canWriteSpaceContent,
  useAppContext,
} from '../context/AppContext';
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

const ROLE_CAPABILITIES: Record<SpaceRole, readonly string[]> = {
  OWNER: [
    '查看空间、知识库、资源与任务结果',
    '添加/移除成员与调整所有成员角色',
    '创建、编辑、归档知识库与管理资源',
    '发起问答或调查任务',
    '空间删除/移交所有权权限',
  ],
  ADMIN: [
    '查看空间、知识库、资源与任务结果',
    '添加/移除非 OWNER 成员与调整角色',
    '创建、编辑、归档知识库与管理资源',
    '发起问答或调查任务',
  ],
  EDITOR: [
    '查看空间、知识库、资源与任务结果',
    '创建、编辑、归档知识库与管理资源',
    '发起问答或调查任务',
    '不可管理空间成员（受服务端 RBAC 限制）',
  ],
  CONTRIBUTOR: [
    '查看空间、知识库、资源与任务结果',
    '上传或登记资源，受限创建知识库',
    '发起问答或调查任务',
    '不可管理空间成员（受服务端 RBAC 限制）',
  ],
  VIEWER: [
    '仅查看空间、知识库、资源与任务结果',
    '不可创建/编辑资源或发起任务',
    '不可管理空间成员',
  ],
};

export function SpaceDetailPage(): React.ReactElement {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const { api, persona, actorState, selectSpace } = useAppContext();

  const [reloadTick, setReloadTick] = useState(0);
  const [kbStatusFilter, setKbStatusFilter] = useState<'ALL' | KnowledgeBaseStatus>('ALL');
  const [kbPage, setKbPage] = useState(1);
  const [kbPageSize, setKbPageSize] = useState(20);
  const [kbReloadTick, setKbReloadTick] = useState(0);

  // Create KB form state
  const [kbName, setKbName] = useState('');
  const [kbDescription, setKbDescription] = useState('');
  const [kbIdempotencyKey, setKbIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [creatingKb, setCreatingKb] = useState(false);
  const [mutatingKbId, setMutatingKbId] = useState<string | null>(null);
  const [kbActionError, setKbActionError] = useState<{
    key: string;
    error: PlatformApiError;
  } | null>(null);
  const [kbActionNotice, setKbActionNotice] = useState<{ key: string; text: string } | null>(null);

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
        selectSpaceRef.current(space.id);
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
    kbActionNotice && kbActionNotice.key === requestKey ? kbActionNotice.text : null;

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
              ? `已将知识库「${updated.name}」归档（ARCHIVED）`
              : `已将知识库「${updated.name}」恢复为活跃状态（ACTIVE）`,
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

  if (effective.status === 'loading') {
    return <LoadingSkeleton label="正在加载空间详情与权限上下文..." rows={3} />;
  }

  if (effective.status === 'error' && effective.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert error={effective.error} onRetry={() => setReloadTick((t) => t + 1)} />
        <div>
          <Link to="/spaces" className={styles.btnSecondary}>
            返回空间列表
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
    ? actorState.data?.organizations.find((o) => o.id === space.organizationId)?.name ??
      space.organizationId
    : null;

  const canCreateKb = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';
  const canArchiveKb = canEditOrArchiveKnowledgeBase(space.role);

  return (
    <div className={styles.page} data-testid={`space-detail-${space.id}`}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{space.name}</h1>
            <SpaceTypeBadge type={space.type} />
            <RoleBadge role={space.role} />
            <StatusBadge status={space.status} />
          </div>
          <p className={styles.pageSubtitle}>
            空间 UUID: <code className={styles.mono}>{space.id}</code>
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link to="/spaces" className={styles.btnSecondary}>
            返回空间列表
          </Link>
          <Link to={`/spaces/${space.id}/members`} className={styles.btnPrimary}>
            成员与角色管理（{members.total}）
          </Link>
        </div>
      </div>

      {!canCreateKb ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="kb-permission-readonly-notice"
        >
          当前您在此空间的角色为 <strong>{space.role}</strong>。
          {space.role === 'VIEWER'
            ? 'VIEWER 角色为只读权限，不可创建、编辑或归档知识库及资源（受服务端 RBAC 403 控制）。'
            : '当前空间已归档，不可创建新知识库。'}
        </div>
      ) : null}

      {scopedKbNotice ? (
        <div className={styles.noticeSuccess} role="status">
          {scopedKbNotice}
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
                生成新 Idempotency-Key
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
                空间知识库目录
              </h2>
              <p className={styles.pageSubtitle}>
                支持管理多元知识来源（文档文件 PDF/DOCX/Markdown/TXT、公开网页、Git 仓库元数据）；不把代码仓库设为唯一来源。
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
                <option value="ALL">全部知识库状态</option>
                <option value="ACTIVE">ACTIVE（活跃）</option>
                <option value="ARCHIVED">ARCHIVED（已归档）</option>
              </select>
            </div>
          </div>

          {effectiveKbs.status === 'loading' ? (
            <LoadingSkeleton label="正在加载空间知识库列表..." rows={2} />
          ) : effectiveKbs.status === 'error' && effectiveKbs.error ? (
            <ErrorAlert
              error={effectiveKbs.error}
              onRetry={() => setKbReloadTick((t) => t + 1)}
            />
          ) : effectiveKbs.data && effectiveKbs.data.items.length === 0 ? (
            <EmptyState
              title="当前空间暂无知识库"
              description={
                canCreateKb
                  ? '可通过右侧“新建知识库”表单创建第一个知识库，随后上传文档或登记网页/Git 仓库资源。'
                  : '当前筛选条件下没有知识库记录。'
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
                        <StatusBadge status={kb.status} />
                        <span className={styles.itemMeta}>
                          资源数量：<strong>{kb.resourceCount}</strong>
                        </span>
                      </div>
                      <p className={styles.itemMeta}>
                        {kb.description ?? '暂无知识库说明'}
                      </p>
                      <p className={styles.itemMeta}>
                        知识库 UUID: <code className={styles.mono}>{kb.id}</code> · 更新时间:{' '}
                        {kb.updatedAt}
                      </p>
                    </div>

                    <div className={styles.itemActions}>
                      <Link
                        to={`/spaces/${space.id}/knowledge-bases/${kb.id}`}
                        className={styles.btnPrimary}
                      >
                        进入知识库与资源
                      </Link>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        disabled={!canArchiveKb || mutatingKbId === kb.id}
                        onClick={() => void handleToggleKbStatus(kb)}
                      >
                        {kb.status === 'ACTIVE' ? '归档知识库' : '恢复知识库'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>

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
            </>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="create-kb-heading">
          <h2 id="create-kb-heading" className={styles.cardTitle}>
            新建知识库
          </h2>
          <p className={styles.hint}>
            知识库归属当前空间（<code>{space.name}</code>），创建后可上传文件或登记网页/仓库来源元数据。
          </p>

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
                placeholder="例如：2026 产品与行业知识库"
                value={kbName}
                disabled={!canCreateKb || creatingKb}
                onChange={(e) => setKbName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="kb-description-input" className={styles.label}>
                知识库说明（可选）
              </label>
              <textarea
                id="kb-description-input"
                name="description"
                rows={3}
                maxLength={2000}
                className={styles.input}
                placeholder="简要描述本知识库收录的文档、网页或代码仓库范围..."
                value={kbDescription}
                disabled={!canCreateKb || creatingKb}
                onChange={(e) => setKbDescription(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="kb-idempotency-key" className={styles.label}>
                Idempotency-Key（幂等键）
              </label>
              <div className={styles.inlineInputRow}>
                <input
                  id="kb-idempotency-key"
                  name="idempotencyKey"
                  type="text"
                  maxLength={128}
                  className={`${styles.input} ${styles.mono}`}
                  value={kbIdempotencyKey}
                  disabled={!canCreateKb || creatingKb}
                  onChange={(e) => setKbIdempotencyKey(e.target.value)}
                />
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={!canCreateKb || creatingKb}
                  onClick={() => setKbIdempotencyKey(generateIdempotencyKey())}
                >
                  生成新 Key
                </button>
              </div>
            </div>

            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canCreateKb || creatingKb}
            >
              {creatingKb ? '创建中...' : '创建知识库'}
            </button>
          </form>
        </section>
      </div>

      <section className={styles.card} aria-labelledby="space-meta-heading">
        <h2 id="space-meta-heading" className={styles.cardTitle}>
          空间基础信息
        </h2>
        <dl className={styles.metaList}>
          <div className={styles.metaItem}>
            <dt>空间类型</dt>
            <dd>{space.type}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>当前角色</dt>
            <dd>{space.role}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>所属组织</dt>
            <dd>
              {space.organizationId ? (
                <Link to={`/organizations/${space.organizationId}`}>{orgName}</Link>
              ) : (
                '无（个人空间）'
              )}
            </dd>
          </div>
          <div className={styles.metaItem}>
            <dt>所有者 ID</dt>
            <dd className={styles.mono}>{space.ownerUserId}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>创建时间</dt>
            <dd>{space.createdAt}</dd>
          </div>
          <div className={styles.metaItem}>
            <dt>更新时间</dt>
            <dd>{space.updatedAt}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.card} aria-labelledby="space-capabilities-heading">
        <h2 id="space-capabilities-heading" className={styles.cardTitle}>
          当前角色权限说明（服务端按 SpaceRole 授权）
        </h2>
        <ul className={styles.capabilityList}>
          {ROLE_CAPABILITIES[space.role].map((item) => (
            <li key={item} className={styles.capabilityItem}>
              {item}
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.card} aria-labelledby="space-members-preview-heading">
        <div className={styles.pageHeader}>
          <h2 id="space-members-preview-heading" className={styles.cardTitle}>
            成员概览（共 {members.total} 人）
          </h2>
          <Link to={`/spaces/${space.id}/members`} className={styles.btnSecondary}>
            管理全部成员
          </Link>
        </div>
        {members.items.length === 0 ? (
          <EmptyState title="暂无成员记录" description="该空间目前没有返回成员列表。" />
        ) : (
          <ul className={styles.capabilityList}>
            {members.items.map((m) => (
              <li key={m.id} className={styles.capabilityItem}>
                <strong>{m.displayName}</strong> · {m.role} ({m.status})
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.card} aria-labelledby="space-b06-links-heading">
        <h2 id="space-b06-links-heading" className={styles.cardTitle}>
          问答与调查会话 / 任务工作台
        </h2>
        <p className={styles.pageSubtitle}>
          进入当前空间的会话工作台或任务中心发起问答（QNA）与调查（INVESTIGATION）任务，订阅持久 SSE
          状态流并查看受控结果投影与引用。KnowledgeWeaver 外部协议当前为 <code>NONE/TBD</code>。
        </p>
        <div className={styles.itemActions}>
          <Link to={`/spaces/${space.id}/sessions`} className={styles.btnPrimary}>
            进入会话工作台
          </Link>
          <Link to={`/spaces/${space.id}/tasks`} className={styles.btnSecondary}>
            查看空间任务与发起任务
          </Link>
        </div>
      </section>
    </div>
  );
}
