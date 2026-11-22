import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type { Space, SpaceMemberListResponse, SpaceRole } from '../api/types';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

interface SpaceDetailState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  members: SpaceMemberListResponse | null;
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

  const requestKey = `${persona}:${spaceId}:${reloadTick}`;
  const [state, setState] = useState<SpaceDetailState>({
    key: requestKey,
    status: 'loading',
    space: null,
    members: null,
    error: null,
  });

  const seqRef = useRef(0);
  const currentKeyRef = useRef(requestKey);
  currentKeyRef.current = requestKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  useEffect(() => {
    const controller = new AbortController();
    seqRef.current += 1;
    const mySeq = seqRef.current;
    const keySnapshot = requestKey;

    // Immediately clear stale space data before issuing the new request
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
        if (controller.signal.aborted || mySeq !== seqRef.current || currentKeyRef.current !== keySnapshot) {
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

  // Synchronous render-time key guard: never flash previous space's cached content
  const effective: SpaceDetailState =
    state.key === requestKey
      ? state
      : { key: requestKey, status: 'loading', space: null, members: null, error: null };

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

      <div className={styles.cardGrid}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>知识库与资源目录（B04 接入范围）</h2>
          <p className={styles.pageSubtitle}>
            该空间下的知识库列表与受控文件上传/网页仓库登记将在 B04 批次接入此空间上下文。
          </p>
        </section>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>问答/调查会话与任务（B06 接入范围）</h2>
          <p className={styles.pageSubtitle}>
            该空间下的 Session 与 Task SSE 实时状态流将在 B06 批次接入；KnowledgeWeaver 外部协议当前为 <code>NONE/TBD</code>。
          </p>
        </section>
      </div>
    </div>
  );
}
