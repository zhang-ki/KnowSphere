import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import {
  applyTaskSnapshot,
  createTaskViewState,
  isTerminalStatus,
  runTaskEventStream,
  type TaskViewState,
} from '../api/taskEvents';
import type {
  KnowledgeBase,
  ResultReferenceItem,
  Session,
  Space,
  Task,
  TaskListResponse,
  TaskStatus,
} from '../api/types';
import { ActionMenu, type ActionMenuItem } from '../components/ActionMenu';
import { IconCheck, IconCopy } from '../components/Icons';
import {
  CitationSourceList,
  InvestigationTracePanel,
} from '../components/InvestigationTracePanel';
import { MarkdownContent } from '../components/MarkdownContent';
import { Pagination } from '../components/Pagination';
import {
  ResultStatusDetailBadge,
  StatusBadge,
  TaskOperationBadge,
  TaskStatusBadge,
} from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TaskLaunchForm } from '../components/TaskLaunchForm';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import { buildCitationJumpUrl } from '../utils/citations';
import { formatFriendlyTime } from '../utils/format';
import { loadAllSpaceKnowledgeBases, parseExplicitKbParams } from '../utils/knowledgeBases';
import styles from './Pages.module.css';

interface SessionHeadState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  session: Session | null;
  knowledgeBases: KnowledgeBase[];
  explicitScopeError: string | null;
  error: PlatformApiError | null;
}

interface SessionTasksState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: TaskListResponse | null;
  error: PlatformApiError | null;
}

async function loadSessionInSpace(
  api: ReturnType<typeof useAppContext>['api'],
  spaceId: string,
  sessionId: string,
  signal: AbortSignal
): Promise<Session | null> {
  const session = await api.getSession(sessionId, signal);
  return session.spaceId === spaceId ? session : null;
}

export function SessionDetailPage(): React.ReactElement {
  const { spaceId = '', sessionId = '' } = useParams<{
    spaceId: string;
    sessionId: string;
  }>();
  const [searchParams] = useSearchParams();
  const { api, persona, selectSpace } = useAppContext();
  const navigate = useNavigate();

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [tasksReloadTick, setTasksReloadTick] = useState(0);
  const [liveTasks, setLiveTasks] = useState<Record<string, TaskViewState>>({});
  const [prefillQuestion, setPrefillQuestion] = useState(
    () => searchParams.get('prefill')?.trim() ?? ''
  );
  const [checkingRefId, setCheckingRefId] = useState<string | null>(null);
  const [refAuthError, setRefAuthError] = useState<{ key: string; error: PlatformApiError } | null>(
    null
  );
  const [renaming, setRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [mutatingSession, setMutatingSession] = useState(false);
  const [openScopeSignal, setOpenScopeSignal] = useState(
    () => (searchParams.get('adjustScope') === '1' ? 1 : 0)
  );
  const [copiedTaskId, setCopiedTaskId] = useState<string | null>(null);
  const [sessionActionError, setSessionActionError] = useState<{
    key: string;
    error: PlatformApiError;
  } | null>(null);
  const [sessionActionNotice, setSessionActionNotice] = useState<{
    key: string;
    text: string;
  } | null>(null);

  const refCheckAbortRef = useRef<AbortController | null>(null);
  const questionInputRef = useRef<HTMLTextAreaElement | null>(null);
  const scopeSectionRef = useRef<HTMLDivElement | null>(null);

  const explicitKbParams = useMemo(
    () => parseExplicitKbParams(searchParams),
    [searchParams]
  );
  const explicitKbSignature = explicitKbParams.hasExplicitParam
    ? explicitKbParams.queryString
    : '';
  const headKey = `${persona}:${spaceId}:${sessionId}:${explicitKbSignature}:${headReloadTick}`;
  const tasksBaseKey = `${persona}:${spaceId}:${sessionId}:${statusFilter}:${page}:${pageSize}`;
  const tasksKey = `${tasksBaseKey}:${tasksReloadTick}`;

  const [headState, setHeadState] = useState<SessionHeadState>({
    key: headKey,
    status: 'loading',
    space: null,
    session: null,
    knowledgeBases: [],
    explicitScopeError: null,
    error: null,
  });

  const [tasksState, setTasksState] = useState<SessionTasksState>({
    key: tasksKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const headSeqRef = useRef(0);
  const tasksSeqRef = useRef(0);
  const currentHeadKeyRef = useRef(headKey);
  currentHeadKeyRef.current = headKey;
  const currentTasksKeyRef = useRef(tasksKey);
  currentTasksKeyRef.current = tasksKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  const adjustScopeParam = searchParams.get('adjustScope');
  const prefillParam = searchParams.get('prefill')?.trim() ?? '';

  useEffect(() => {
    if (adjustScopeParam === '1') {
      setOpenScopeSignal((n) => n + 1);
    }
    if (prefillParam) {
      setPrefillQuestion(prefillParam);
    }
  }, [adjustScopeParam, prefillParam, spaceId, sessionId]);

  useEffect(() => {
    setPage(1);
    setLiveTasks({});
    setCheckingRefId(null);
    setRefAuthError(null);
    setRenaming(false);
    setRenameInput('');
    setMutatingSession(false);
    setSessionActionError(null);
    setSessionActionNotice(null);
    return () => {
      refCheckAbortRef.current?.abort();
    };
  }, [spaceId, sessionId, persona]);

  const handleFocusQuestion = useCallback((text?: string) => {
    if (text !== undefined) {
      setPrefillQuestion(text);
    }
    window.setTimeout(() => {
      questionInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      questionInputRef.current?.focus();
    }, 30);
  }, []);

  const handleFocusScope = useCallback(() => {
    setOpenScopeSignal((n) => n + 1);
    setTimeout(() => {
      scopeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }, []);

  const handleCopyAnswer = useCallback(async (taskId: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedTaskId(taskId);
      setTimeout(() => {
        setCopiedTaskId((curr) => (curr === taskId ? null : curr));
      }, 1800);
    } catch {
      // Ignore clipboard unavailability in restricted environments
    }
  }, []);

  const handleAuthorizedReferenceOpen = useCallback(
    async (ref: ResultReferenceItem) => {
      if (!ref.knowledgeBaseId || !ref.resourceId || checkingRefId) {
        return;
      }
      const keySnapshot = headKey;
      refCheckAbortRef.current?.abort();
      const controller = new AbortController();
      refCheckAbortRef.current = controller;
      setCheckingRefId(ref.id);
      setRefAuthError(null);

      try {
        const resource = await api.getResource(ref.resourceId, controller.signal);
        if (controller.signal.aborted || currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        if (resource.spaceId !== spaceId || resource.knowledgeBaseId !== ref.knowledgeBaseId) {
          setRefAuthError({
            key: keySnapshot,
            error: new PlatformApiError(403, {
              code: 'FORBIDDEN',
              message: '引用目标资源不属于当前授权空间或知识库，已阻止跨空间跳转。',
              requestId: 'client-session-ref-auth-check',
              details: [],
            }),
          });
          return;
        }
        const targetUrl = buildCitationJumpUrl(spaceId, ref);
        if (targetUrl) {
          navigate(targetUrl);
        }
      } catch (err) {
        if (
          !isAbortError(err) &&
          !controller.signal.aborted &&
          currentHeadKeyRef.current === keySnapshot
        ) {
          setRefAuthError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setCheckingRefId(null);
        }
      }
    },
    [api, spaceId, headKey, checkingRefId, navigate]
  );

  useEffect(() => {
    const controller = new AbortController();
    headSeqRef.current += 1;
    const mySeq = headSeqRef.current;
    const keySnapshot = headKey;

    setHeadState({
      key: keySnapshot,
      status: 'loading',
      space: null,
      session: null,
      knowledgeBases: [],
      explicitScopeError: null,
      error: null,
    });

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      loadSessionInSpace(api, spaceId, sessionId, controller.signal),
      loadAllSpaceKnowledgeBases(api, spaceId, controller.signal, {
        explicitKbIds: explicitKbParams.kbIds,
        explicitParamError: explicitKbParams.invalidParamError,
      }),
    ])
      .then(([space, session, kbRes]) => {
        if (
          controller.signal.aborted ||
          mySeq !== headSeqRef.current ||
          currentHeadKeyRef.current !== keySnapshot
        ) {
          return;
        }
        if (!session) {
          setHeadState({
            key: keySnapshot,
            status: 'error',
            space: null,
            session: null,
            knowledgeBases: [],
            explicitScopeError: null,
            error: new PlatformApiError(404, {
              code: 'NOT_FOUND',
              message: '请求的会话不存在或不属于当前空间',
              requestId: 'client-session-not-found',
              details: [],
            }),
          });
          return;
        }
        setHeadState({
          key: keySnapshot,
          status: 'ready',
          space,
          session,
          knowledgeBases: kbRes.items,
          explicitScopeError: kbRes.explicitScopeError,
          error: null,
        });
        selectSpaceRef.current(space.id);
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== headSeqRef.current) {
          return;
        }
        setHeadState({
          key: keySnapshot,
          status: 'error',
          space: null,
          session: null,
          knowledgeBases: [],
          explicitScopeError: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, sessionId, explicitKbParams, headKey]);

  useEffect(() => {
    const controller = new AbortController();
    tasksSeqRef.current += 1;
    const mySeq = tasksSeqRef.current;
    const keySnapshot = tasksKey;

    setTasksState((prev) =>
      prev.key.startsWith(`${tasksBaseKey}:`) && prev.status === 'ready'
        ? prev
        : { key: keySnapshot, status: 'loading', data: null, error: null }
    );

    api
      .listTasks(
        {
          spaceId,
          sessionId,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          page,
          pageSize,
        },
        controller.signal
      )
      .then((res) => {
        if (
          controller.signal.aborted ||
          mySeq !== tasksSeqRef.current ||
          currentTasksKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setTasksState({ key: keySnapshot, status: 'ready', data: res, error: null });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== tasksSeqRef.current) {
          return;
        }
        setTasksState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, sessionId, statusFilter, page, pageSize, tasksBaseKey, tasksKey]);

  const effectiveHead: SessionHeadState =
    headState.key === headKey
      ? headState
      : {
          key: headKey,
          status: 'loading',
          space: null,
          session: null,
          knowledgeBases: [],
          explicitScopeError: null,
          error: null,
        };

  const effectiveTasks: SessionTasksState =
    tasksState.key.startsWith(`${tasksBaseKey}:`)
      ? tasksState
      : { key: tasksKey, status: 'loading', data: null, error: null };

  // Stream active non-terminal tasks inline via SSE
  const nonTerminalTasks = useMemo(() => {
    const items = effectiveTasks.data?.items ?? [];
    return items.filter((item) => {
      const live = liveTasks[item.id];
      return !isTerminalStatus(live ? live.status : item.status);
    });
  }, [effectiveTasks.data, liveTasks]);

  const nonTerminalIdsKey = nonTerminalTasks.map((t) => t.id).join(',');

  useEffect(() => {
    if (nonTerminalTasks.length === 0) {
      return;
    }
    const keySnapshot = tasksKey;
    const controllers: AbortController[] = [];

    for (const task of nonTerminalTasks) {
      const controller = new AbortController();
      controllers.push(controller);
      const initial = liveTasks[task.id] ?? createTaskViewState(task);

      void runTaskEventStream({
        api,
        initial,
        signal: controller.signal,
        onState: (next) => {
          if (controller.signal.aborted || currentTasksKeyRef.current !== keySnapshot) {
            return;
          }
          setLiveTasks((prev) => ({ ...prev, [task.id]: next }));
          if (isTerminalStatus(next.status)) {
            setTasksReloadTick((t) => t + 1);
          }
        },
        onConnection: () => {
          // Inline stream recovers on next reload or task detail page
        },
      });
    }

    return () => {
      for (const c of controllers) {
        c.abort();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, nonTerminalIdsKey, tasksKey]);

  const kbNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const kb of effectiveHead.knowledgeBases) {
      map.set(kb.id, kb.name);
    }
    return map;
  }, [effectiveHead.knowledgeBases]);

  const initialSelectedKbIds = useMemo(
    () => (explicitKbParams.kbIds.length > 0 ? explicitKbParams.kbIds : undefined),
    [explicitKbParams.kbIds]
  );
  const lastTaskKbIds = useMemo(
    () => effectiveTasks.data?.items[0]?.knowledgeBaseIds,
    [effectiveTasks.data]
  );

  const handleTaskCreated = (task: Task) => {
    setPrefillQuestion('');
    setLiveTasks((prev) => ({ ...prev, [task.id]: createTaskViewState(task) }));
    setPage(1);
    setStatusFilter('ALL');
    setTasksReloadTick((t) => t + 1);
  };

  const handleRenameSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (mutatingSession) return;
      const trimmed = renameInput.trim();
      if (!trimmed) return;
      const keySnapshot = headKey;
      setMutatingSession(true);
      setSessionActionError(null);
      setSessionActionNotice(null);
      try {
        const updated = await api.updateSession(sessionId, { title: trimmed });
        if (currentHeadKeyRef.current !== keySnapshot) return;
        setHeadState((prev) =>
          prev.key === keySnapshot && prev.status === 'ready'
            ? { ...prev, session: updated }
            : prev
        );
        setRenaming(false);
        setSessionActionNotice({ key: keySnapshot, text: `已将会话重命名为「${updated.title}」。` });
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setSessionActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutatingSession(false);
        }
      }
    },
    [api, headKey, mutatingSession, renameInput, sessionId]
  );

  const handleSessionStatusChange = useCallback(
    async (nextStatus: 'ACTIVE' | 'ARCHIVED') => {
      if (mutatingSession) return;
      const keySnapshot = headKey;
      setMutatingSession(true);
      setSessionActionError(null);
      setSessionActionNotice(null);
      try {
        const updated = await api.updateSession(sessionId, { status: nextStatus });
        if (currentHeadKeyRef.current !== keySnapshot) return;
        setHeadState((prev) =>
          prev.key === keySnapshot && prev.status === 'ready'
            ? { ...prev, session: updated }
            : prev
        );
        setRenaming(false);
        setSessionActionNotice({
          key: keySnapshot,
          text:
            updated.status === 'ARCHIVED'
              ? '已归档当前会话。仍可浏览旧回答并核对原文引用。'
              : '已恢复会话，可以继续提问。',
        });
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setSessionActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutatingSession(false);
        }
      }
    },
    [api, headKey, mutatingSession, sessionId]
  );

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载会话..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert
          error={effectiveHead.error}
          onRetry={() => setHeadReloadTick((t) => t + 1)}
        />
        <div>
          <Link to={`/spaces/${spaceId}/sessions`} className={styles.btnSecondary}>
            返回会话列表
          </Link>
        </div>
      </div>
    );
  }

  const { space, session, knowledgeBases, explicitScopeError } = effectiveHead;
  if (!space || !session) {
    return <EmptyState title="未找到会话" description="目标会话不可用或已被移除。" />;
  }

  const orderedTurns = [...(effectiveTasks.data?.items ?? [])]
    .map((task) => {
      const live = liveTasks[task.id];
      return {
        task,
        view: live ? applyTaskSnapshot(live, task) : createTaskViewState(task),
      };
    })
    .reverse();

  const canManageSession = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';
  const isArchivedSession = session.status === 'ARCHIVED';
  const scopedSessionError =
    sessionActionError && sessionActionError.key === headKey ? sessionActionError.error : null;
  const scopedSessionNotice =
    sessionActionNotice && sessionActionNotice.key === headKey ? sessionActionNotice.text : null;

  const headerMenuItems: ActionMenuItem[] = [];
  if (canManageSession && !renaming) {
    if (isArchivedSession) {
      headerMenuItems.push({
        key: 'restore',
        label: mutatingSession ? '处理中…' : '恢复会话',
        disabled: mutatingSession,
        testId: 'session-detail-restore-btn',
        onClick: () => void handleSessionStatusChange('ACTIVE'),
      });
    } else {
      headerMenuItems.push({
        key: 'rename',
        label: '重命名',
        disabled: mutatingSession,
        testId: 'session-detail-rename-btn',
        onClick: () => {
          setRenameInput(session.title);
          setRenaming(true);
        },
      });
      headerMenuItems.push({
        key: 'archive',
        label: mutatingSession ? '处理中…' : '归档会话',
        disabled: mutatingSession,
        testId: 'session-detail-archive-btn',
        onClick: () => void handleSessionStatusChange('ARCHIVED'),
      });
    }
  }
  headerMenuItems.push({
    key: 'kbs',
    label: '管理知识库',
    to: `/spaces/${space.id}`,
    dividerBefore: headerMenuItems.length > 0,
  });
  headerMenuItems.push({
    key: 'all-sessions',
    label: '全部会话',
    to: `/spaces/${space.id}/sessions`,
  });

  return (
    <div className={styles.pageNarrow} data-testid={`session-detail-${session.id}`}>
      {/* Minimal Single-Line Editorial Header */}
      <div className={styles.sessionHeaderBar}>
        <div className={styles.sessionHeaderMain}>
          {renaming ? (
            <form
              className={styles.inlineInputRow}
              onSubmit={(e) => void handleRenameSubmit(e)}
              data-testid="session-detail-rename-form"
            >
              <label htmlFor="session-detail-rename-input" className="sr-only">
                重命名会话
              </label>
              <input
                id="session-detail-rename-input"
                type="text"
                required
                minLength={1}
                maxLength={200}
                className={styles.input}
                value={renameInput}
                disabled={mutatingSession}
                onChange={(e) => setRenameInput(e.target.value)}
              />
              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={mutatingSession || !renameInput.trim()}
              >
                {mutatingSession ? '保存中...' : '保存'}
              </button>
              <button
                type="button"
                className={styles.btnGhost}
                disabled={mutatingSession}
                onClick={() => setRenaming(false)}
              >
                取消
              </button>
            </form>
          ) : (
            <div className={styles.itemTitleRow}>
              <h1 className={styles.pageTitle}>{session.title}</h1>
              {isArchivedSession ? <StatusBadge status={session.status} /> : null}
            </div>
          )}
          <p className={styles.pageSubtitle}>
            {space.name} · 更新于{' '}
            <span title={session.updatedAt}>{formatFriendlyTime(session.updatedAt)}</span>
          </p>
        </div>

        <div className={styles.rowActions}>
          {effectiveTasks.data && effectiveTasks.data.total > 5 ? (
            <select
              aria-label="按任务状态筛选"
              className={styles.select}
              style={{ width: 'auto', padding: '5px 8px', fontSize: '0.82rem' }}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | TaskStatus);
                setPage(1);
              }}
            >
              <option value="ALL">全部状态</option>
              <option value="SUCCEEDED">已完成</option>
              <option value="RUNNING">检索中</option>
              <option value="QUEUED">排队中</option>
              <option value="FAILED">执行失败</option>
            </select>
          ) : null}

          <ActionMenu
            label="更多会话操作"
            items={headerMenuItems}
            triggerTestId="session-header-menu-btn"
          />
        </div>
      </div>

      {scopedSessionNotice ? (
        <div className={styles.noticeSuccess} role="status" data-testid="session-detail-notice">
          {scopedSessionNotice}
        </div>
      ) : null}
      {scopedSessionError ? <ErrorAlert error={scopedSessionError} /> : null}
      {refAuthError && refAuthError.key === headKey ? <ErrorAlert error={refAuthError.error} /> : null}

      {/* Conversation History Stream FIRST (Primary Reading Surface) */}
      <section aria-label="对话记录">
        {effectiveTasks.status === 'loading' ? (
          <LoadingSkeleton label="正在加载会话记录..." rows={2} />
        ) : effectiveTasks.status === 'error' && effectiveTasks.error ? (
          <ErrorAlert
            error={effectiveTasks.error}
            onRetry={() => setTasksReloadTick((t) => t + 1)}
          />
        ) : orderedTurns.length === 0 ? (
          <div className={styles.noticeQuiet}>
            在下方确认搜索范围并输入问题即可开始，所有回答均附带可核对的原文出处。
          </div>
        ) : (
          <>
            <div className={styles.editorialStream} data-testid="session-chat-stream">
              {orderedTurns.map(({ task, view }) => {
                const result = view.result;
                const kbNames = task.knowledgeBaseIds.map((id) => kbNameMap.get(id) ?? '知识库');
                const isInsufficient = result?.statusDetail === 'INSUFFICIENT';
                const isConflicted = result?.statusDetail === 'CONFLICTED';

                return (
                  <article
                    key={task.id}
                    className={styles.editorialTurn}
                    data-testid={`task-row-${task.id}`}
                  >
                    <div className={styles.editorialQuestionBlock}>
                      <p className={styles.editorialQuestionText}>{task.input.question}</p>
                      <div className={styles.editorialScopeLine}>
                        <TaskOperationBadge operation={task.operation} />
                        <span>{kbNames.join('、')}</span>
                        <span title={task.updatedAt}>· {formatFriendlyTime(task.updatedAt)}</span>
                      </div>
                    </div>

                    <div className={styles.editorialAnswerBlock}>
                      {view.status === 'SUCCEEDED' && result ? (
                        <>
                          {isConflicted ? (
                            <div
                              className={styles.conflictBox}
                              role="status"
                              data-testid={`conflicted-notice-${task.id}`}
                            >
                              <strong>不同资料给出了矛盾的结论</strong> — 以下已列出各方原文依据，请结合生效时间与适用范围核对。
                            </div>
                          ) : null}

                          {isInsufficient ? (
                            <div
                              className={styles.insufficientBox}
                              role="status"
                              data-testid={`insufficient-notice-${task.id}`}
                            >
                              <strong>所选知识库里找不到足够依据</strong>
                              <p className={styles.hint} style={{ margin: '4px 0 8px' }}>
                                可扩大知识库范围，或换个问法再试。
                              </p>
                              {!isArchivedSession ? (
                                <div className={styles.rowActions}>
                                  <button
                                    type="button"
                                    className={styles.btnSecondary}
                                    onClick={handleFocusScope}
                                  >
                                    调整知识库范围
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.btnPrimary}
                                    onClick={() => handleFocusQuestion(task.input.question)}
                                  >
                                    修改问题重试
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          ) : null}

                          <MarkdownContent
                            content={result.summary}
                            testId={`chat-answer-${task.id}`}
                          />

                          {result.unansweredItems.length > 0 ? (
                            <p className={styles.hint}>
                              仍待核实：{result.unansweredItems.join('；')}
                            </p>
                          ) : null}

                          {result.references.length > 0 ? (
                            <div
                              className={styles.sourcesSection}
                              data-testid={`chat-references-${task.id}`}
                            >
                              <div className={styles.sourcesLabel}>
                                参考来源（{result.references.length}）
                              </div>
                              <CitationSourceList
                                references={result.references}
                                checkingRefId={checkingRefId}
                                onOpenReference={(ref) => void handleAuthorizedReferenceOpen(ref)}
                              />
                            </div>
                          ) : null}

                          {result.toolTraces && result.toolTraces.length > 0 ? (
                            <InvestigationTracePanel
                              toolTraces={result.toolTraces}
                              testId={`chat-traces-${task.id}`}
                            />
                          ) : null}
                        </>
                      ) : view.status === 'FAILED' ? (
                        <div className={styles.noticeWarning}>
                          <strong>本次回答未能完成</strong>：
                          {view.error?.message ?? '服务处理异常，请稍后重试。'}
                          {!isArchivedSession ? (
                            <div className={styles.rowActions} style={{ marginTop: 8 }}>
                              <button
                                type="button"
                                className={styles.btnSecondary}
                                onClick={() => handleFocusQuestion(task.input.question)}
                              >
                                重新提问
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <div className={styles.liveProgressBox} role="status" aria-live="polite">
                          <div className={styles.rowActions}>
                            <TaskStatusBadge status={view.status} />
                            <span>
                              {view.status === 'RUNNING'
                                ? '正在查找资料并整理依据…'
                                : '已提交，正在准备检索…'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className={styles.subtleActionBtn}
                            onClick={() => setTasksReloadTick((t) => t + 1)}
                          >
                            刷新
                          </button>
                        </div>
                      )}

                      <div className={styles.editorialFooterBar}>
                        <div className={styles.rowActions}>
                          {result && result.statusDetail !== 'ANSWERED' ? (
                            <ResultStatusDetailBadge detail={result.statusDetail} />
                          ) : null}
                        </div>
                        <div className={styles.editorialFooterActions}>
                          {view.status === 'SUCCEEDED' && result?.summary ? (
                            <button
                              type="button"
                              className={styles.subtleActionBtn}
                              onClick={() => void handleCopyAnswer(task.id, result.summary)}
                            >
                              {copiedTaskId === task.id ? (
                                <>
                                  <IconCheck size={13} />
                                  <span>已复制</span>
                                </>
                              ) : (
                                <>
                                  <IconCopy size={13} />
                                  <span>复制回答</span>
                                </>
                              )}
                            </button>
                          ) : null}
                          <Link
                            to={`/spaces/${space.id}/tasks/${task.id}`}
                            className={styles.subtleActionBtn}
                          >
                            完整详情 →
                          </Link>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {effectiveTasks.data && effectiveTasks.data.total > effectiveTasks.data.pageSize ? (
              <Pagination
                page={effectiveTasks.data.page}
                pageSize={effectiveTasks.data.pageSize}
                total={effectiveTasks.data.total}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
                ariaLabel="会话提问分页"
              />
            ) : null}
          </>
        )}
      </section>

      {/* Bottom Sticky Follow-up Composer (or 1-line Archived Strip) */}
      <div className={styles.sessionComposerDock}>
        {isArchivedSession ? (
          <div
            className={styles.archivedStrip}
            role="status"
            data-testid="session-archived-banner"
          >
            <span>当前会话已归档，仍可查看所有历史回答和出处。</span>
            {canManageSession ? (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={mutatingSession}
                onClick={() => void handleSessionStatusChange('ACTIVE')}
              >
                {mutatingSession ? '处理中…' : '恢复会话'}
              </button>
            ) : null}
          </div>
        ) : (
          <TaskLaunchForm
            space={space}
            knowledgeBases={knowledgeBases}
            fixedSessionId={session.id}
            compactScope
            openScopeSignal={openScopeSignal}
            initialQuestion={prefillQuestion}
            initialSelectedKbIds={initialSelectedKbIds}
            explicitScopeError={explicitScopeError}
            fallbackSelectedKbIds={lastTaskKbIds}
            questionInputRef={questionInputRef}
            scopeSectionRef={scopeSectionRef}
            onTaskCreated={handleTaskCreated}
          />
        )}
      </div>

      <TechnicalDetails
        title="技术详情"
        items={[
          { label: '会话 ID', value: session.id },
          { label: '所属空间 ID', value: space.id },
          { label: '创建时间', value: session.createdAt, copyable: false },
          { label: '更新时间', value: session.updatedAt, copyable: false },
        ]}
      />
    </div>
  );
}
