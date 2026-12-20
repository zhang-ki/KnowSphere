import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { logoutSession } from '../api/authApi';
import { MOCK_PERSONA_OPTIONS, type MockPersonaId } from '../api/mockServer';
import { useAppContext } from '../context/AppContext';
import styles from './AppShell.module.css';
import { AuthPanel } from './AuthPanel';
import {
  IconBook,
  IconBuilding,
  IconClock,
  IconHome,
  IconLayers,
  IconMessage,
  IconUsers,
} from './Icons';
import { ErrorAlert, LoadingSkeleton } from './StatusFeedback';

const SPACE_TYPE_SHORT: Record<string, string> = {
  PERSONAL: '个人',
  TEAM: '团队',
};

export function AppShell(): React.ReactElement {
  const {
    mode,
    persona,
    storageIdentity,
    setPersona,
    setLiveBearerToken,
    actorState,
    refreshActor,
    activeSpaceId,
    selectSpace,
  } = useAppContext();

  const navigate = useNavigate();
  const location = useLocation();

  const handleSpaceSwitch = (nextSpaceId: string) => {
    if (!nextSpaceId) {
      return;
    }
    selectSpace(nextSpaceId);
    if (/^\/spaces\/[^/]+\/members/.test(location.pathname)) {
      navigate(`/spaces/${nextSpaceId}/members`);
    } else if (/^\/spaces\/[^/]+\/sessions/.test(location.pathname)) {
      navigate(`/spaces/${nextSpaceId}/sessions`);
    } else if (/^\/spaces\/[^/]+\/tasks/.test(location.pathname)) {
      navigate(`/spaces/${nextSpaceId}/tasks`);
    } else if (/^\/spaces\/[^/]+/.test(location.pathname)) {
      navigate(`/spaces/${nextSpaceId}`);
    }
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink;

  const secondaryNavClass = ({ isActive }: { isActive: boolean }) =>
    isActive
      ? `${styles.navLink} ${styles.navLinkMuted} ${styles.navLinkActive}`
      : `${styles.navLink} ${styles.navLinkMuted}`;

  const allSpaces = actorState.data?.spaces ?? [];
  const spaces = allSpaces.filter((space) => space.status === 'ACTIVE');
  const archivedSpaceCount = allSpaces.filter((space) => space.status === 'ARCHIVED').length;
  const selectedSidebarSpaceId =
    activeSpaceId && spaces.some((space) => space.id === activeSpaceId)
      ? activeSpaceId
      : (spaces[0]?.id ?? '');
  const currentUser = actorState.data?.user ?? null;
  const isUnauthenticated =
    mode === 'live' &&
    actorState.status === 'error' &&
    actorState.error?.code === 'UNAUTHENTICATED';
  const isNotebookRoute = /^\/spaces\/[^/]+\/sessions\/[^/]+$/.test(location.pathname);

  return (
    <div className={`${styles.shell} ${isNotebookRoute ? styles.shellNotebook : ''}`}>
      <a href="#main-content" className="skip-link">
        跳转到主内容
      </a>

      <aside className={styles.sidebar}>
        <header className={styles.sidebarHeader}>
          <div className={styles.brandRow}>
            <NavLink to="/" className={styles.brandLink}>
              <span className={styles.brandLogo} aria-hidden="true">
                K
              </span>
              <span>KnowSphere</span>
            </NavLink>

            {mode === 'mock' ? (
              <span
                className={styles.modeBadgeMock}
                role="status"
                data-testid="api-mode-badge"
                title="演示模式：使用本地模拟数据"
              >
                演示模式
              </span>
            ) : (
              <span
                className={styles.modeBadgeLive}
                role="status"
                data-testid="api-mode-badge"
                title="已连接在线知识服务"
              >
                在线
              </span>
            )}
          </div>

          <div className={styles.spaceBox}>
            <label htmlFor="space-context-switcher" className={styles.controlLabel}>
              当前空间
            </label>
            <select
              id="space-context-switcher"
              className={styles.select}
              value={selectedSidebarSpaceId}
              disabled={actorState.status !== 'ready' || spaces.length === 0}
              onChange={(e) => handleSpaceSwitch(e.target.value)}
            >
              {spaces.length === 0 ? (
                <option value="">暂无可用空间</option>
              ) : (
                spaces.map((space) => (
                  <option key={space.id} value={space.id}>
                    {space.name}（{SPACE_TYPE_SHORT[space.type] ?? space.type}）
                  </option>
                ))
              )}
            </select>
            {actorState.status === 'ready' && spaces.length <= 1 && archivedSpaceCount > 0 ? (
              <NavLink to="/spaces?status=ARCHIVED" className={styles.spaceHintLink}>
                另有 {archivedSpaceCount} 个已归档空间
              </NavLink>
            ) : null}
          </div>
        </header>

        <nav className={styles.navSection} aria-label="主导航">
          <div className={styles.navPrimaryGroup}>
            <ul className={styles.navList}>
              <li>
                <NavLink to="/" end className={navLinkClass}>
                  <IconHome size={15} />
                  <span>概览</span>
                </NavLink>
              </li>
              {activeSpaceId ? (
                <>
                  <li>
                    <NavLink to={`/spaces/${activeSpaceId}/sessions`} className={navLinkClass}>
                      <IconMessage size={15} />
                      <span>问答会话</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to={`/spaces/${activeSpaceId}`} end className={navLinkClass}>
                      <IconBook size={15} />
                      <span>知识库</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to={`/spaces/${activeSpaceId}/tasks`} className={navLinkClass}>
                      <IconClock size={15} />
                      <span>提问记录</span>
                    </NavLink>
                  </li>
                </>
              ) : null}
            </ul>
          </div>

          <div className={styles.navSecondaryGroup}>
            <div className={styles.navGroupLabel}>空间设置</div>
            <ul className={styles.navList}>
              {activeSpaceId ? (
                <li>
                  <NavLink to={`/spaces/${activeSpaceId}/members`} className={secondaryNavClass}>
                    <IconUsers size={14} />
                    <span>成员管理</span>
                  </NavLink>
                </li>
              ) : null}
              <li>
                <NavLink to="/spaces" end className={secondaryNavClass}>
                  <IconLayers size={14} />
                  <span>我的空间</span>
                </NavLink>
              </li>
              <li>
                <NavLink to="/organizations" className={secondaryNavClass}>
                  <IconBuilding size={14} />
                  <span>组织管理</span>
                </NavLink>
              </li>
            </ul>
          </div>
        </nav>

        <footer className={styles.sidebarFooter}>
          {mode === 'mock' ? (
            <div className={styles.spaceBox}>
              <label htmlFor="identity-switcher" className={styles.controlLabel}>
                切换演示身份
              </label>
              <select
                id="identity-switcher"
                className={styles.select}
                value={persona}
                onChange={(e) => setPersona(e.target.value as MockPersonaId)}
              >
                {MOCK_PERSONA_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className={styles.userCard} data-testid="current-actor-summary">
            {currentUser ? (
              <>
                <div className={styles.userInfo}>
                  <span className={styles.avatar} aria-hidden="true">
                    {(currentUser.displayName || currentUser.email || 'U').slice(0, 1).toUpperCase()}
                  </span>
                  <div className={styles.userMeta}>
                    <span className={styles.userName}>{currentUser.displayName}</span>
                    {currentUser.email ? (
                      <span className={styles.userSub}>{currentUser.email}</span>
                    ) : null}
                  </div>
                </div>
                {mode === 'live' ? (
                  <button
                    type="button"
                    className={styles.logoutBtn}
                    onClick={() => {
                      setLiveBearerToken('');
                      void logoutSession().finally(() => {
                        void refreshActor();
                      });
                    }}
                  >
                    退出
                  </button>
                ) : null}
              </>
            ) : actorState.status === 'loading' ? (
              <span className={styles.userSub}>正在加载账号...</span>
            ) : (
              <span className={styles.userSub}>未登录</span>
            )}
          </div>
        </footer>
      </aside>

      <div className={styles.contentColumn}>
        <main
          id="main-content"
          className={`${styles.main} ${isNotebookRoute ? styles.mainNotebook : ''}`}
          tabIndex={-1}
        >
          {isUnauthenticated ? (
            <AuthPanel onAuthenticated={() => void refreshActor()} />
          ) : actorState.status === 'error' && actorState.error ? (
            <ErrorAlert
              error={actorState.error}
              onRecoverAuth={mode === 'mock' ? () => setPersona('alice') : () => void refreshActor()}
              onRetry={() => void refreshActor()}
            />
          ) : !storageIdentity || !actorState.data ? (
            <LoadingSkeleton label="正在加载工作台..." rows={2} />
          ) : (
            <Outlet key={storageIdentity} />
          )}
        </main>
      </div>
    </div>
  );
}
