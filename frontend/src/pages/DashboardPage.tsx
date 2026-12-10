import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type { Session } from '../api/types';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { useAppContext } from '../context/AppContext';
import { formatFriendlyTime } from '../utils/format';
import styles from './Pages.module.css';

interface RecentSessionsState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  items: Session[];
  error: PlatformApiError | null;
}

export function DashboardPage(): React.ReactElement {
  const { api, mode, persona, actorState, activeSpace } = useAppContext();
  const actor = actorState.data;
  const activeSpaceId = activeSpace?.id ?? '';
  const recentKey = `${persona}:${activeSpaceId}`;

  const [recentState, setRecentState] = useState<RecentSessionsState>({
    key: recentKey,
    status: 'loading',
    items: [],
    error: null,
  });

  useEffect(() => {
    if (!actor || !activeSpaceId) {
      setRecentState({ key: recentKey, status: 'ready', items: [], error: null });
      return;
    }
    const controller = new AbortController();
    setRecentState({ key: recentKey, status: 'loading', items: [], error: null });

    api
      .listSessions(
        {
          spaceId: activeSpaceId,
          status: 'ACTIVE',
          page: 1,
          pageSize: 5,
        },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setRecentState({
          key: recentKey,
          status: 'ready',
          items: res.items.filter((s) => s.status === 'ACTIVE'),
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setRecentState({
          key: recentKey,
          status: 'error',
          items: [],
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [actor, activeSpaceId, api, recentKey]);

  if (!actor) {
    return <LoadingSkeleton label="正在加载工作台..." rows={2} />;
  }

  const effectiveRecent: RecentSessionsState =
    recentState.key === recentKey
      ? recentState
      : { key: recentKey, status: 'loading', items: [], error: null };

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>欢迎回来，{actor.user.displayName}</h1>
          <p className={styles.pageSubtitle}>
            上传文档或同步代码仓库，状态变为「可以提问」后即可在会话中发问并核对原文出处。
          </p>
        </div>
        <div className={styles.headerActions}>
          {activeSpace ? (
            <>
              <Link to={`/spaces/${activeSpace.id}/sessions`} className={styles.btnPrimary}>
                开始提问
              </Link>
              <Link to={`/spaces/${activeSpace.id}`} className={styles.btnSecondary}>
                管理知识库
              </Link>
            </>
          ) : (
            <Link to="/spaces" className={styles.btnPrimary}>
              选择工作空间
            </Link>
          )}
        </div>
      </div>

      {mode === 'mock' ? (
        <div className={styles.noticeWarning} role="note">
          当前运行于 <strong>演示模式</strong>：数据由本地示例提供，可在左侧切换不同演示身份体验权限效果。
        </div>
      ) : null}

      <section className={styles.statStrip} aria-label="工作台概览">
        <div className={styles.statCard}>
          <span className={styles.statLabel}>当前工作空间</span>
          <span className={styles.statValue}>{activeSpace ? activeSpace.name : '未选择'}</span>
          <span className={styles.statSub}>
            {activeSpace
              ? activeSpace.type === 'PERSONAL'
                ? '个人专属知识工作台'
                : '团队协作知识空间'
              : '请先在左侧选择空间'}
          </span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>近期活跃会话</span>
          <span className={styles.statValue}>
            {effectiveRecent.status === 'ready' ? `${effectiveRecent.items.length} 个` : '—'}
          </span>
          <span className={styles.statSub}>仅统计使用中的最近对话</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>可用空间</span>
          <span className={styles.statValue}>
            {actor.spaces.filter((space) => space.status === 'ACTIVE').length} 个
          </span>
          <span className={styles.statSub}>个人与团队空间完全隔离</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>所属组织</span>
          <span className={styles.statValue}>{actor.organizations.length} 个</span>
          <span className={styles.statSub}>支持成员邀请与分级权限</span>
        </div>
      </section>

      {activeSpace ? (
        <section
          className={styles.card}
          aria-labelledby="recent-sessions-heading"
          data-testid="dashboard-recent-sessions"
        >
          <div className={styles.pageHeader}>
            <div>
              <h2 id="recent-sessions-heading" className={styles.cardTitle}>
                最近会话
              </h2>
              <p className={styles.hint}>从首页快速继续当前空间的近期对话（已归档会话不会显示在此处）。</p>
            </div>
            <Link to={`/spaces/${activeSpace.id}/sessions`} className={styles.btnSecondary}>
              全部会话
            </Link>
          </div>

          {effectiveRecent.status === 'loading' ? (
            <LoadingSkeleton label="正在加载最近会话..." rows={2} />
          ) : effectiveRecent.status === 'error' && effectiveRecent.error ? (
            <ErrorAlert error={effectiveRecent.error} />
          ) : effectiveRecent.items.length === 0 ? (
            <EmptyState
              title="还没有近期会话"
              description="新建一个会话主题，即可基于当前空间的知识库开始问答。"
              action={
                <Link to={`/spaces/${activeSpace.id}/sessions`} className={styles.btnPrimary}>
                  新建会话
                </Link>
              }
            />
          ) : (
            <div className={styles.listStack}>
              {effectiveRecent.items.map((session) => (
                <article
                  key={session.id}
                  className={styles.itemCard}
                  data-testid={`recent-session-card-${session.id}`}
                >
                  <div className={styles.itemMain}>
                    <div className={styles.itemTitleRow}>
                      <h3 className={styles.itemTitle}>
                        <Link to={`/spaces/${session.spaceId}/sessions/${session.id}`}>
                          {session.title}
                        </Link>
                      </h3>
                    </div>
                    <p className={styles.itemMeta}>
                      {session.taskCount} 条提问 · 更新于{' '}
                      <span title={session.updatedAt}>{formatFriendlyTime(session.updatedAt)}</span>
                    </p>
                  </div>
                  <div className={styles.itemActions}>
                    <Link
                      to={`/spaces/${session.spaceId}/sessions/${session.id}`}
                      className={styles.btnPrimary}
                      data-testid={`recent-session-continue-${session.id}`}
                    >
                      继续对话
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <div className={styles.cardGrid}>
        <section className={styles.card} aria-labelledby="active-space-heading">
          <h2 id="active-space-heading" className={styles.cardTitle}>
            当前工作空间
          </h2>
          {activeSpace ? (
            <>
              <div className={styles.itemTitleRow}>
                <strong>{activeSpace.name}</strong>
                <SpaceTypeBadge type={activeSpace.type} />
                <RoleBadge role={activeSpace.role} />
                {activeSpace.status !== 'ACTIVE' ? (
                  <StatusBadge status={activeSpace.status} />
                ) : null}
              </div>
              <p className={styles.hint}>
                可在左侧边栏随时切换个人或团队空间。
              </p>
              <div className={styles.itemActions}>
                <Link to={`/spaces/${activeSpace.id}/sessions`} className={styles.btnPrimary}>
                  问答会话
                </Link>
                <Link to={`/spaces/${activeSpace.id}`} className={styles.btnSecondary}>
                  知识库
                </Link>
                <Link to={`/spaces/${activeSpace.id}/tasks`} className={styles.btnSecondary}>
                  提问记录
                </Link>
                <Link to={`/spaces/${activeSpace.id}/members`} className={styles.btnSecondary}>
                  成员管理
                </Link>
              </div>
            </>
          ) : (
            <EmptyState
              title="尚未选择空间"
              description="请从左侧切换器选择一个空间，或前往空间列表新建空间。"
            />
          )}
        </section>

        <section className={styles.card} aria-labelledby="actor-card-heading">
          <h2 id="actor-card-heading" className={styles.cardTitle}>
            账号信息
          </h2>
          <dl className={styles.metaList}>
            <div className={styles.metaItem}>
              <dt>用户名</dt>
              <dd>{actor.user.displayName}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>邮箱</dt>
              <dd>{actor.user.email ?? '未绑定邮箱'}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>可见空间</dt>
              <dd>{actor.spaces.length} 个</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>所属组织</dt>
              <dd>{actor.organizations.length} 个</dd>
            </div>
          </dl>
          <div className={styles.itemActions}>
            <Link to="/spaces" className={styles.btnSecondary}>
              所有空间
            </Link>
            <Link to="/organizations" className={styles.btnSecondary}>
              组织管理
            </Link>
          </div>
        </section>
      </div>

      <TechnicalDetails
        title="技术详情"
        items={[
          { label: '用户 ID', value: actor.user.id },
          { label: '外部标识', value: actor.user.externalSubject, copyable: false },
          { label: '个人空间 ID', value: actor.personalSpaceId },
          { label: '当前空间 ID', value: activeSpace?.id },
        ]}
      />
    </div>
  );
}
