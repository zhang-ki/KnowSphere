import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { logoutSession } from '../api/authApi';
import { MOCK_PERSONA_OPTIONS, type MockPersonaId } from '../api/mockServer';
import { useAppContext } from '../context/AppContext';
import styles from './AppShell.module.css';
import { AuthPanel } from './AuthPanel';
import { ErrorAlert, LoadingSkeleton } from './StatusFeedback';

export function AppShell(): React.ReactElement {
  const {
    mode,
    persona,
    setPersona,
    setLiveBearerToken,
    actorState,
    refreshActor,
    activeSpaceId,
    activeSpace,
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

  const spaces = actorState.data?.spaces ?? [];
  const currentUser = actorState.data?.user ?? null;

  return (
    <div className={styles.shell}>
      <a href="#main-content" className="skip-link">
        跳转到主内容
      </a>

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.brandGroup}>
            <NavLink to="/" className={styles.brandLink}>
              <span>KnowSphere</span>
              <span className={styles.brandSub}>平台应用壳</span>
            </NavLink>

            {mode === 'mock' ? (
              <span
                className={styles.modeBadgeMock}
                role="status"
                data-testid="api-mode-badge"
                title="本地使用 contracts/platform/fixtures/*.json 驱动 Mock API，未连接真实 Spring Boot 后端"
              >
                Mock 模式（未连接真实后端）
              </span>
            ) : (
              <span
                className={styles.modeBadgeLive}
                role="status"
                data-testid="api-mode-badge"
              >
                Live 模式（直连后端 API）
              </span>
            )}
          </div>

          <div className={styles.contextBar}>
            {mode === 'mock' ? (
              <div className={styles.controlGroup}>
                <label htmlFor="identity-switcher" className={styles.controlLabel}>
                  身份切换器（演示/401态）
                </label>
                <select
                  id="identity-switcher"
                  className={styles.select}
                  value={persona}
                  onChange={(e) => setPersona(e.target.value as MockPersonaId)}
                >
                  {MOCK_PERSONA_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label} [{option.roleSummary}]
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>账号会话</span>
                <div className={styles.liveAuthRow}>
                  {currentUser ? (
                    <>
                      <span>{currentUser.email || currentUser.displayName}</span>
                      <button
                        type="button"
                        className={styles.refreshBtn}
                        onClick={() => {
                          setLiveBearerToken('');
                          void logoutSession().finally(() => {
                            void refreshActor();
                          });
                        }}
                      >
                        退出登录
                      </button>
                    </>
                  ) : (
                    <span>请在下方面板注册或登录</span>
                  )}
                </div>
              </div>
            )}

            <div className={styles.controlGroup}>
              <label htmlFor="space-context-switcher" className={styles.controlLabel}>
                当前空间上下文
              </label>
              <select
                id="space-context-switcher"
                className={styles.select}
                value={activeSpaceId ?? ''}
                disabled={actorState.status !== 'ready' || spaces.length === 0}
                onChange={(e) => handleSpaceSwitch(e.target.value)}
              >
                {spaces.length === 0 ? (
                  <option value="">暂无可用空间</option>
                ) : (
                  spaces.map((space) => (
                    <option key={space.id} value={space.id}>
                      {space.name} ({space.type} · {space.role})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
        </div>

        <div className={styles.navWrap}>
          <div className={styles.navInner}>
            <nav aria-label="主导航">
              <ul className={styles.navList}>
                <li>
                  <NavLink to="/" end className={navLinkClass}>
                    概览
                  </NavLink>
                </li>
                <li>
                  <NavLink to="/organizations" className={navLinkClass}>
                    组织管理
                  </NavLink>
                </li>
                <li>
                  <NavLink to="/spaces" end className={navLinkClass}>
                    空间列表
                  </NavLink>
                </li>
                {activeSpaceId ? (
                  <>
                    <li>
                      <NavLink to={`/spaces/${activeSpaceId}`} end className={navLinkClass}>
                        空间详情
                      </NavLink>
                    </li>
                    <li>
                      <NavLink to={`/spaces/${activeSpaceId}/members`} className={navLinkClass}>
                        成员与角色
                      </NavLink>
                    </li>
                    <li>
                      <NavLink to={`/spaces/${activeSpaceId}/sessions`} className={navLinkClass}>
                        会话工作台
                      </NavLink>
                    </li>
                    <li>
                      <NavLink to={`/spaces/${activeSpaceId}/tasks`} className={navLinkClass}>
                        任务与结果
                      </NavLink>
                    </li>
                  </>
                ) : null}
              </ul>
            </nav>

            <div className={styles.actorPill} data-testid="current-actor-summary">
              {currentUser ? (
                <span>
                  当前用户：<strong>{currentUser.displayName}</strong>
                  {activeSpace ? ` · 当前空间：${activeSpace.name} (${activeSpace.role})` : ''}
                </span>
              ) : actorState.status === 'loading' ? (
                <span>正在加载用户身份...</span>
              ) : (
                <span>未认证会话</span>
              )}
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" className={styles.main} tabIndex={-1}>
        {mode === 'live' &&
        actorState.status === 'error' &&
        actorState.error?.code === 'UNAUTHENTICATED' ? (
          <AuthPanel onAuthenticated={() => void refreshActor()} />
        ) : actorState.status === 'error' && actorState.error ? (
          <ErrorAlert
            error={actorState.error}
            onRecoverAuth={mode === 'mock' ? () => setPersona('alice') : () => void refreshActor()}
            onRetry={() => void refreshActor()}
          />
        ) : actorState.status === 'loading' && !actorState.data ? (
          <LoadingSkeleton label="正在加载当前认证主体与可见空间..." rows={2} />
        ) : (
          <Outlet />
        )}
      </main>

      <footer className={styles.footer}>
        KnowSphere Platform API <code>KS-PLATFORM-API-v1.0-DRAFT</code> ·{' '}
        {mode === 'mock'
          ? 'Mock 模式（基于 contracts/platform/fixtures，未连接真实后端与 KnowledgeWeaver）'
          : 'Live 模式（邮箱注册登录 + KnowledgeWeaver kw-external-v1）'}
      </footer>
    </div>
  );
}
