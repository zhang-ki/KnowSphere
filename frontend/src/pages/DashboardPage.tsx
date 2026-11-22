import React from 'react';
import { Link } from 'react-router';
import { RoleBadge, SpaceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, LoadingSkeleton } from '../components/StatusFeedback';
import { useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

export function DashboardPage(): React.ReactElement {
  const { mode, actorState, activeSpace } = useAppContext();
  const actor = actorState.data;

  if (!actor) {
    return <LoadingSkeleton label="正在加载工作台概览..." rows={2} />;
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>平台概览</h1>
          <p className={styles.pageSubtitle}>
            当前身份：<strong>{actor.user.displayName}</strong>（{actor.user.externalSubject}）
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link to="/organizations" className={styles.btnSecondary}>
            浏览组织
          </Link>
          <Link to="/spaces" className={styles.btnPrimary}>
            管理空间
          </Link>
        </div>
      </div>

      {mode === 'mock' ? (
        <div className={styles.noticeWarning} role="note">
          当前运行于 <strong>Mock 模式（未连接真实后端）</strong>：所有组织、空间与成员数据由{' '}
          <code>contracts/platform/fixtures/*.json</code> 确定性模拟提供，可使用顶部“身份切换器”演练不同空间角色与{' '}
          <code>401 UNAUTHENTICATED</code> 会话过期场景。
        </div>
      ) : null}

      <div className={styles.cardGrid}>
        <section className={styles.card} aria-labelledby="actor-card-heading">
          <h2 id="actor-card-heading" className={styles.cardTitle}>
            当前认证主体
          </h2>
          <dl className={styles.metaList}>
            <div className={styles.metaItem}>
              <dt>显示名称</dt>
              <dd>{actor.user.displayName}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>邮箱</dt>
              <dd>{actor.user.email ?? '未设置'}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>状态</dt>
              <dd>{actor.user.status}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>个人空间 ID</dt>
              <dd className={styles.mono}>{actor.personalSpaceId}</dd>
            </div>
          </dl>
        </section>

        <section className={styles.card} aria-labelledby="active-space-heading">
          <h2 id="active-space-heading" className={styles.cardTitle}>
            当前空间上下文
          </h2>
          {activeSpace ? (
            <>
              <div className={styles.itemTitleRow}>
                <strong>{activeSpace.name}</strong>
                <SpaceTypeBadge type={activeSpace.type} />
                <RoleBadge role={activeSpace.role} />
              </div>
              <dl className={styles.metaList}>
                <div className={styles.metaItem}>
                  <dt>空间 ID</dt>
                  <dd className={styles.mono}>{activeSpace.id}</dd>
                </div>
                <div className={styles.metaItem}>
                  <dt>状态</dt>
                  <dd>
                    <StatusBadge status={activeSpace.status} />
                  </dd>
                </div>
              </dl>
              <div className={styles.itemActions}>
                <Link to={`/spaces/${activeSpace.id}`} className={styles.btnSecondary}>
                  进入空间详情
                </Link>
                <Link to={`/spaces/${activeSpace.id}/members`} className={styles.btnSecondary}>
                  成员与角色
                </Link>
                <Link to={`/spaces/${activeSpace.id}/sessions`} className={styles.btnSecondary}>
                  会话工作台
                </Link>
                <Link to={`/spaces/${activeSpace.id}/tasks`} className={styles.btnSecondary}>
                  任务与结果
                </Link>
              </div>
            </>
          ) : (
            <EmptyState
              title="尚未选择空间"
              description="请从顶部空间上下文切换器选择一个空间，或前往空间列表新建空间。"
            />
          )}
        </section>
      </div>

      <section className={styles.card} aria-labelledby="downstream-scope-heading">
        <h2 id="downstream-scope-heading" className={styles.cardTitle}>
          模块导航与批次数边界说明
        </h2>
        <p className={styles.pageSubtitle}>
          B02 交付平台应用壳、身份/空间上下文切换、组织与空间成员管理；B04 交付空间下知识库目录、资源列表/筛选/详情、公开网页与 Git 仓库元数据登记、受控文件上传与版本历史/归档/逻辑删除；B06 交付会话管理、问答/调查任务发起、持久 SSE 状态流与受控结果引用。KnowledgeWeaver 外部协议当前为 <code>NONE/TBD</code>。
        </p>
        <div className={styles.itemActions}>
          <Link to="/organizations" className={styles.btnSecondary}>
            组织目录（{actor.organizations.length}）
          </Link>
          <Link to="/spaces" className={styles.btnSecondary}>
            可见空间（{actor.spaces.length}）
          </Link>
        </div>
      </section>
    </div>
  );
}
