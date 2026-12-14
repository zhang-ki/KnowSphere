import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { KnowledgeBase, Session } from '../api/types';
import { IconPlus } from '../components/Icons';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { formatKbReadinessBadge, getKbReadiness } from '../components/TaskLaunchForm';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import { formatFriendlyTime } from '../utils/format';
import { loadAllSpaceKnowledgeBases } from '../utils/knowledgeBases';
import styles from './Pages.module.css';

interface DashboardDataState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  sessions: Session[];
  knowledgeBases: KnowledgeBase[];
  knowledgeBaseTotal: number;
  knowledgeBasesComplete: boolean;
  error: PlatformApiError | null;
}

function getDayBucket(iso: string): '今天' | '昨天' | '更早' {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '更早';
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86_400_000;
  if (ts >= todayStart) return '今天';
  if (ts >= yesterdayStart) return '昨天';
  return '更早';
}

export function DashboardPage(): React.ReactElement {
  const { api, mode, persona, actorState, activeSpace } = useAppContext();
  const navigate = useNavigate();
  const actor = actorState.data;
  const activeSpaceId = activeSpace?.id ?? '';
  const dataKey = `${persona}:${activeSpaceId}`;

  const [state, setState] = useState<DashboardDataState>({
    key: dataKey,
    status: 'loading',
    sessions: [],
    knowledgeBases: [],
    knowledgeBaseTotal: 0,
    knowledgeBasesComplete: true,
    error: null,
  });

  const [creatingNew, setCreatingNew] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [creatingBusy, setCreatingBusy] = useState(false);
  const [createError, setCreateError] = useState<PlatformApiError | null>(null);
  const newInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const currentDataKeyRef = useRef(dataKey);
  currentDataKeyRef.current = dataKey;
  const createSeqRef = useRef(0);
  const createAbortRef = useRef<AbortController | null>(null);
  const creatingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      createSeqRef.current += 1;
      createAbortRef.current?.abort();
      createAbortRef.current = null;
      creatingRef.current = false;
    };
  }, []);

  useEffect(() => {
    createSeqRef.current += 1;
    createAbortRef.current?.abort();
    createAbortRef.current = null;
    creatingRef.current = false;
    setCreatingBusy(false);
    setCreatingNew(false);
    setNewTitle('');
    setCreateError(null);
  }, [dataKey]);

  useEffect(() => {
    if (creatingNew) {
      newInputRef.current?.focus();
    }
  }, [creatingNew]);

  useEffect(() => {
    if (!actor || !activeSpaceId) {
      setState({
        key: dataKey,
        status: 'ready',
        sessions: [],
        knowledgeBases: [],
        knowledgeBaseTotal: 0,
        knowledgeBasesComplete: true,
        error: null,
      });
      return;
    }
    const controller = new AbortController();
    setState({
      key: dataKey,
      status: 'loading',
      sessions: [],
      knowledgeBases: [],
      knowledgeBaseTotal: 0,
      knowledgeBasesComplete: true,
      error: null,
    });

    Promise.all([
      api.listSessions(
        {
          spaceId: activeSpaceId,
          status: 'ACTIVE',
          page: 1,
          pageSize: 8,
        },
        controller.signal
      ),
      loadAllSpaceKnowledgeBases(api, activeSpaceId, controller.signal, {
        status: 'ACTIVE',
      }),
    ])
      .then(([sessRes, kbRes]) => {
        if (controller.signal.aborted) return;
        const activeKbs = kbRes.items.filter((kb) => kb.status === 'ACTIVE');
        setState({
          key: dataKey,
          status: 'ready',
          sessions: sessRes.items.filter((s) => s.status === 'ACTIVE'),
          knowledgeBases: activeKbs,
          knowledgeBaseTotal: Math.max(kbRes.total, activeKbs.length),
          knowledgeBasesComplete: kbRes.complete,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setState({
          key: dataKey,
          status: 'error',
          sessions: [],
          knowledgeBases: [],
          knowledgeBaseTotal: 0,
          knowledgeBasesComplete: true,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [actor, activeSpaceId, api, dataKey]);

  const effective: DashboardDataState =
    state.key === dataKey
      ? state
      : {
          key: dataKey,
          status: 'loading',
          sessions: [],
          knowledgeBases: [],
          knowledgeBaseTotal: 0,
          knowledgeBasesComplete: true,
          error: null,
        };

  const groupedSessions = useMemo(() => {
    const groups: Array<{ label: '今天' | '昨天' | '更早'; items: Session[] }> = [];
    for (const session of effective.sessions) {
      const label = getDayBucket(session.updatedAt);
      const existing = groups.find((g) => g.label === label);
      if (existing) {
        existing.items.push(session);
      } else {
        groups.push({ label, items: [session] });
      }
    }
    return groups;
  }, [effective.sessions]);

  if (!actor) {
    return <LoadingSkeleton label="正在加载工作台..." rows={2} />;
  }

  const canWrite = Boolean(
    activeSpace && canWriteSpaceContent(activeSpace.role) && activeSpace.status === 'ACTIVE'
  );
  const totalSearchable = effective.knowledgeBases.reduce(
    (sum, kb) => sum + getKbReadiness(kb).searchable,
    0
  );
  const visibleKnowledgeBases = effective.knowledgeBases.slice(0, 6);

  const handleQuickCreateSession = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!activeSpace || creatingRef.current || creatingBusy) return;
    const title = newTitle.trim();
    if (!title) return;

    const keySnapshot = dataKey;
    const targetSpaceId = activeSpace.id;
    createSeqRef.current += 1;
    const mySeq = createSeqRef.current;
    const controller = new AbortController();
    createAbortRef.current = controller;
    creatingRef.current = true;
    setCreatingBusy(true);
    setCreateError(null);

    const isCurrentAttempt = () =>
      mountedRef.current &&
      !controller.signal.aborted &&
      createSeqRef.current === mySeq &&
      currentDataKeyRef.current === keySnapshot;

    try {
      const created = await api.createSession(
        { spaceId: targetSpaceId, title },
        generateIdempotencyKey(),
        controller.signal
      );
      if (!isCurrentAttempt()) {
        return;
      }
      navigate(`/spaces/${targetSpaceId}/sessions/${created.id}`);
    } catch (err) {
      if (!isAbortError(err) && isCurrentAttempt()) {
        setCreateError(toPlatformApiError(err));
      }
    } finally {
      if (mountedRef.current && createSeqRef.current === mySeq) {
        creatingRef.current = false;
        createAbortRef.current = null;
        setCreatingBusy(false);
      }
    }
  };

  return (
    <div className={styles.pageNarrow}>
      <div className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>欢迎回来，{actor.user.displayName}</p>
          <h1 id="recent-sessions-heading" className={styles.pageTitle}>最近会话</h1>
        </div>
        <div className={styles.headerActions}>
          {activeSpace ? (
            canWrite ? (
              <button
                type="button"
                className={styles.btnPrimary}
                data-testid="dashboard-new-session-btn"
                onClick={() => setCreatingNew((prev) => !prev)}
              >
                <IconPlus size={15} />
                <span>新对话</span>
              </button>
            ) : (
              <Link to={`/spaces/${activeSpace.id}`} className={styles.btnSecondary}>
                查看知识库
              </Link>
            )
          ) : (
            <Link to="/spaces" className={styles.btnPrimary}>
              选择工作空间
            </Link>
          )}
        </div>
      </div>

      {mode === 'mock' ? (
        <div className={styles.noticeQuiet} role="note">
          当前为演示模式，可在左下角切换演示身份体验权限效果。
        </div>
      ) : null}

      {creatingNew && activeSpace && canWrite ? (
        <form
          className={styles.inlineCreateBar}
          onSubmit={(e) => void handleQuickCreateSession(e)}
          data-testid="dashboard-inline-session-form"
        >
          <label htmlFor="dashboard-new-session-title" className="sr-only">
            新对话主题
          </label>
          <input
            ref={newInputRef}
            id="dashboard-new-session-title"
            type="text"
            required
            minLength={1}
            maxLength={200}
            className={styles.input}
            placeholder="输入新对话主题，例如：核对退款期限或阅读 PDF 报告…"
            value={newTitle}
            disabled={creatingBusy}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={creatingBusy || !newTitle.trim()}
          >
            {creatingBusy ? '创建中…' : '开始对话'}
          </button>
          <button
            type="button"
            className={styles.btnGhost}
            disabled={creatingBusy}
            onClick={() => {
              setCreatingNew(false);
              setCreateError(null);
            }}
          >
            取消
          </button>
        </form>
      ) : null}

      {createError ? <ErrorAlert error={createError} /> : null}

      {activeSpace ? (
        <section
          className={styles.flatSection}
          aria-labelledby="recent-sessions-heading"
          data-testid="dashboard-recent-sessions"
        >
          {effective.status === 'loading' ? (
            <LoadingSkeleton label="正在加载最近会话..." rows={3} />
          ) : effective.status === 'error' && effective.error ? (
            <ErrorAlert error={effective.error} />
          ) : effective.sessions.length === 0 ? (
            effective.knowledgeBaseTotal === 0 ||
            (effective.knowledgeBasesComplete && totalSearchable === 0) ? (
              <EmptyState
                title="先添加一份资料"
                description="添加文档、网页或代码仓库后，就可以提问并核对原文出处。"
                action={
                  <div className={styles.rowActions}>
                    <Link to={`/spaces/${activeSpace.id}`} className={styles.btnPrimary}>
                      前往知识库
                    </Link>
                    {canWrite ? (
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        onClick={() => setCreatingNew(true)}
                      >
                        新对话
                      </button>
                    ) : null}
                  </div>
                }
              />
            ) : totalSearchable > 0 ? (
              <EmptyState
                title="用已有资料开始提问"
                description={
                  effective.knowledgeBasesComplete
                    ? `当前空间已有 ${totalSearchable} 份可提问资料，新建对话即可发问。`
                    : `当前空间已有至少 ${totalSearchable} 份可提问资料，新建对话即可发问。`
                }
                action={
                  <div className={styles.rowActions}>
                    {canWrite ? (
                      <button
                        type="button"
                        className={styles.btnPrimary}
                        onClick={() => setCreatingNew(true)}
                      >
                        新对话
                      </button>
                    ) : null}
                    <Link to={`/spaces/${activeSpace.id}`} className={styles.btnSecondary}>
                      查看知识库
                    </Link>
                  </div>
                }
              />
            ) : (
              <EmptyState
                title="开始新对话"
                description="新建对话即可基于当前空间资料提问，或前往知识库查看全部资料。"
                action={
                  <div className={styles.rowActions}>
                    {canWrite ? (
                      <button
                        type="button"
                        className={styles.btnPrimary}
                        onClick={() => setCreatingNew(true)}
                      >
                        新对话
                      </button>
                    ) : null}
                    <Link to={`/spaces/${activeSpace.id}`} className={styles.btnSecondary}>
                      查看知识库
                    </Link>
                  </div>
                }
              />
            )
          ) : (
            <div className={styles.groupedRows}>
              {groupedSessions.map((group) => (
                <div key={group.label} className={styles.rowGroup}>
                  <div className={styles.rowGroupLabel}>{group.label}</div>
                  <div className={styles.flatList}>
                    {group.items.map((session) => (
                      <div
                        key={session.id}
                        className={styles.flatRow}
                        data-testid={`recent-session-card-${session.id}`}
                      >
                        <Link
                          to={`/spaces/${session.spaceId}/sessions/${session.id}`}
                          className={styles.flatRowTitleLink}
                        >
                          {session.title}
                        </Link>
                        <div className={styles.flatRowMeta}>
                          <span>{session.taskCount} 次提问</span>
                          <span title={session.updatedAt}>
                            {formatFriendlyTime(session.updatedAt)}
                          </span>
                          <Link
                            to={`/spaces/${session.spaceId}/sessions/${session.id}`}
                            className={styles.flatRowContinue}
                            data-testid={`recent-session-continue-${session.id}`}
                          >
                            继续对话
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              <div className={styles.sectionFooterRow}>
                <Link to={`/spaces/${activeSpace.id}/sessions`} className={styles.linkMuted}>
                  查看全部对话 →
                </Link>
              </div>
            </div>
          )}
        </section>
      ) : (
        <EmptyState
          title="尚未选择工作空间"
          description="从左侧选择一个空间，或前往空间列表创建新空间。"
          action={
            <Link to="/spaces" className={styles.btnPrimary}>
              前往空间列表
            </Link>
          }
        />
      )}

      {activeSpace && effective.status === 'ready' && visibleKnowledgeBases.length > 0 ? (
        <section className={styles.flatSection} aria-labelledby="dashboard-kbs-heading">
          <div className={styles.sectionHeaderRow}>
            <h2 id="dashboard-kbs-heading" className={styles.sectionLabel}>
              知识库
            </h2>
            <Link to={`/spaces/${activeSpace.id}`} className={styles.linkMuted}>
              {effective.knowledgeBaseTotal > visibleKnowledgeBases.length
                ? `管理知识库（共 ${effective.knowledgeBaseTotal} 个） →`
                : '管理知识库 →'}
            </Link>
          </div>
          <div className={styles.flatList}>
            {visibleKnowledgeBases.map((kb) => (
              <div key={kb.id} className={styles.flatRow}>
                <Link
                  to={`/spaces/${activeSpace.id}/knowledge-bases/${kb.id}`}
                  className={styles.flatRowTitleLink}
                >
                  {kb.name}
                </Link>
                <div className={styles.flatRowMeta}>
                  <span>{formatKbReadinessBadge(kb)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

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
