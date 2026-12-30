import { answerText } from '../utils/citations';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import { loadPagedOptions } from '../utils/pagedOptions';
import {
  applyTaskSnapshot,
  createTaskViewState,
  isTerminalStatus,
  runTaskEventStream,
  type TaskViewState,
} from '../api/taskEvents';
import type {
  KnowledgeBase,
  Resource,
  ResourceContextReadRequest,
  ResourceContextReadResponse,
  ResourceOutlineResponse,
  ResultReferenceItem,
  Session,
  Space,
  Task,
  TaskListResponse,
  TaskStatus,
} from '../api/types';
import { ActionMenu, type ActionMenuItem } from '../components/ActionMenu';
import {
  IconBookmark,
  IconCheck,
  IconCopy,
  IconPanelLeft,
  IconPanelRight,
} from '../components/Icons';
import {
  CitationSourceList,
  InvestigationTracePanel,
} from '../components/InvestigationTracePanel';
import { MarkdownContent } from '../components/MarkdownContent';
import { NotebookSourcesPanel } from '../components/NotebookSourcesPanel';
import {
  NotebookStudioPanel,
  type ReaderPreviewState,
  type StudioTabId,
} from '../components/NotebookStudioPanel';
import nbStyles from '../components/NotebookWorkspace.module.css';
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
import { buildCitationJumpUrl, parseCitationLocation } from '../utils/citations';
import { formatFriendlyTime } from '../utils/format';
import { formatTaskErrorMessage } from '../utils/taskError';
import {
  buildSessionScopeStorageKey,
  MAX_TASK_KNOWLEDGE_BASES,
  readSessionScope,
  resolveKbScope,
  writeSessionScope,
} from '../utils/kbScope';
import { loadAllSpaceKnowledgeBases, parseExplicitKbParams } from '../utils/knowledgeBases';
import type { MindMapSourceLink } from '../utils/mindMap';
import {
  buildNotebookNotesKey,
  buildStudioArtifactsKey,
  createClientItemId,
  readNotebookNotes,
  readStudioArtifacts,
  toNoteCitations,
  replaceNote,
  type NotebookNote,
  type StudioArtifact,
} from '../utils/notebookNotes';
import { useLocalCollection } from '../utils/useLocalCollection';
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

type MobilePane = 'sources' | 'chat' | 'studio';

async function loadSessionInSpace(
  api: ReturnType<typeof useAppContext>['api'],
  spaceId: string,
  sessionId: string,
  signal: AbortSignal
): Promise<Session | null> {
  const session = await api.getSession(sessionId, signal);
  return session.spaceId === spaceId ? session : null;
}

// Replace only the passage locator, retaining historical version and revision metadata.
function readerJumpUrl(url: string, request: Partial<ResourceContextReadRequest>): string {
  const [path, query] = url.split('?');
  const params = new URLSearchParams(query);
  const originalPage = params.get('page');
  if (originalPage && !params.has('citedPage') && params.has('evidenceId') && request.pageStart) {
    params.set('citedPage', originalPage);
  }
  for (const key of ['page', 'lineStart', 'lineEnd', 'evidenceId']) params.delete(key);
  if (request.path) params.set('path', request.path);
  if (request.revisionId) params.set('revisionId', request.revisionId);
  if (request.pageStart) {
    params.set('page', String(request.pageStart));
  } else if (request.lineStart) {
    params.set('lineStart', String(request.lineStart));
    if (request.lineEnd) params.set('lineEnd', String(request.lineEnd));
  } else if (request.evidenceId) {
    params.set('evidenceId', request.evidenceId);
  }
  return `${path}?${params}`;
}

export function SessionDetailPage(): React.ReactElement {
  const { spaceId = '', sessionId = '' } = useParams<{
    spaceId: string;
    sessionId: string;
  }>();
  return <SessionWorkspace key={`${spaceId}:${sessionId}`} spaceId={spaceId} sessionId={sessionId} />;
}

function SessionWorkspace({ spaceId, sessionId }: { spaceId: string; sessionId: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { api, mode, storageIdentity, selectSpace, refreshActor } = useAppContext();
  const navigate = useNavigate();

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [headRefreshTick, setHeadRefreshTick] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [tasksReloadTick, setTasksReloadTick] = useState(0);
  const [liveTasks, setLiveTasks] = useState<Record<string, TaskViewState>>({});
  const [prefillQuestion, setPrefillQuestion] = useState(
    () => searchParams.get('prefill')?.trim() ?? ''
  );
  const [checkingRefId, setCheckingRefId] = useState<string | null>(null);
  const [previewingRefId, setPreviewingRefId] = useState<string | null>(null);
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

  // Three-column Notebook UI state
  const [showSourcesPanel, setShowSourcesPanel] = useState(true);
  const [showStudioPanel, setShowStudioPanel] = useState(true);
  const [mobilePane, setMobilePane] = useState<MobilePane>('chat');
  const [studioTab, setStudioTab] = useState<StudioTabId>('studio');

  // Shared manual KB scope selection (synced between Left Sources Panel & TaskLaunchForm)
  const [manualKbIds, setManualKbIds] = useState<string[] | null>(null);

  // Cached per-KB resources for Sources Panel & Mind Map
  const [resourcesByKb, setResourcesByKb] = useState<Record<string, Resource[]>>({});
  const [loadingKbIds, setLoadingKbIds] = useState<Record<string, boolean>>({});
  const [incompleteKbIds, setIncompleteKbIds] = useState<Record<string, boolean>>({});
  const [pollTick, setPollTick] = useState(0);
  const [pollFailureCount, setPollFailureCount] = useState(0);
  const [pollPausedError, setPollPausedError] = useState<PlatformApiError | null>(null);
  const [blockedPollResourceIds, setBlockedPollResourceIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const resourceAbortByKbRef = useRef<Map<string, AbortController>>(new Map());

  // Notes, Studio Artifacts & Inline Reader state
  const notesStorageKey = buildNotebookNotesKey(storageIdentity, spaceId, sessionId);
  const studioStorageKey = buildStudioArtifactsKey(storageIdentity, spaceId, sessionId);
  const sessionScopeStorageKey = buildSessionScopeStorageKey(storageIdentity, spaceId, sessionId);

  const notesCollection = useLocalCollection(notesStorageKey, readNotebookNotes);
  const artifactsCollection = useLocalCollection(studioStorageKey, readStudioArtifacts);
  const notes = notesCollection.items;
  const mutateNotes = notesCollection.mutate;
  const artifacts = artifactsCollection.items;
  const mutateArtifacts = artifactsCollection.mutate;
  const [readerPreview, setReaderPreview] = useState<ReaderPreviewState | null>(null);

  const refCheckAbortRef = useRef<AbortController | null>(null);
  const readerAbortRef = useRef<AbortController | null>(null);
  const questionInputRef = useRef<HTMLTextAreaElement | null>(null);
  const scopeSectionRef = useRef<HTMLDivElement | null>(null);

  const explicitKbParams = useMemo(
    () => parseExplicitKbParams(searchParams),
    [searchParams]
  );
  const explicitKbSignature = explicitKbParams.hasExplicitParam
    ? explicitKbParams.queryString
    : '';
  const headBaseKey = `${storageIdentity}:${spaceId}:${sessionId}:${headReloadTick}:`;
  const headKey = headBaseKey + explicitKbSignature;
  // Dropping an entry preset must not unmount the composer or discard a draft.
  const canReuseHead = useCallback((state: SessionHeadState) =>
    state.status === 'ready' && (state.key === headKey ||
      (!explicitKbSignature && state.key.startsWith(headBaseKey))),
    [headKey, headBaseKey, explicitKbSignature]);
  const tasksBaseKey = `${storageIdentity}:${spaceId}:${sessionId}:${statusFilter}:${page}:${pageSize}`;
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
    setManualKbIds(null);
  }, [storageIdentity, spaceId, sessionId]);

  useEffect(() => {
    if (explicitKbSignature) setManualKbIds(null);
  }, [explicitKbSignature]);

  useEffect(() => {
    setPage(1);
    setLiveTasks({});
    setCheckingRefId(null);
    setPreviewingRefId(null);
    setRefAuthError(null);
    setRenaming(false);
    setRenameInput('');
    setMutatingSession(false);
    setSessionActionError(null);
    setSessionActionNotice(null);
    setMobilePane('chat');
    setStudioTab('studio');
    setReaderPreview(null);
    return () => {
      refCheckAbortRef.current?.abort();
      readerAbortRef.current?.abort();
    };
  }, [spaceId, sessionId, storageIdentity, notesStorageKey, studioStorageKey]);

  useEffect(() => {
    setResourcesByKb({});
    setLoadingKbIds({});
    setIncompleteKbIds({});
    setPollTick(0);
    setPollFailureCount(0);
    setPollPausedError(null);
    setBlockedPollResourceIds(new Set());
    const abortMap = resourceAbortByKbRef.current;
    return () => {
      for (const ctrl of abortMap.values()) {
        ctrl.abort();
      }
      abortMap.clear();
    };
  }, [spaceId, storageIdentity]);

  const handleFocusQuestion = useCallback((text?: string) => {
    setMobilePane('chat');
    if (text !== undefined) {
      setPrefillQuestion(text);
    }
    window.setTimeout(() => {
      questionInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      questionInputRef.current?.focus();
    }, 30);
  }, []);

  const handleFocusScope = useCallback(() => {
    setShowSourcesPanel(true);
    setMobilePane('chat');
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

  const handleRequestLoadKbResources = useCallback(
    (kbId: string, force = false) => {
      if (!kbId) return;
      if (!force && (resourcesByKb[kbId] !== undefined || loadingKbIds[kbId])) {
        return;
      }
      const prevController = resourceAbortByKbRef.current.get(kbId);
      prevController?.abort();
      const controller = new AbortController();
      resourceAbortByKbRef.current.set(kbId, controller);

      setLoadingKbIds((prev) => ({ ...prev, [kbId]: true }));
      loadPagedOptions(
        (page) => api.listResources(kbId, { includeArchived: true, pageSize: 50, page }, controller.signal),
        controller.signal
      )
        .then(({ byId, complete }) => {
          if (controller.signal.aborted) return;
          setResourcesByKb((prev) => ({ ...prev, [kbId]: Array.from(byId.values()) }));
          setIncompleteKbIds((prev) => ({ ...prev, [kbId]: !complete }));
        })
        .catch((err) => {
          if (isAbortError(err) || controller.signal.aborted) return;
          setIncompleteKbIds((prev) => ({ ...prev, [kbId]: true }));
          setResourcesByKb((prev) => (prev[kbId] ? prev : { ...prev, [kbId]: [] }));
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            resourceAbortByKbRef.current.delete(kbId);
            setLoadingKbIds((prev) => ({ ...prev, [kbId]: false }));
          }
        });
    },
    [api, loadingKbIds, resourcesByKb]
  );

  const pendingResources = useMemo(
    () =>
      Object.entries(resourcesByKb).flatMap(([kbId, items]) =>
        loadingKbIds[kbId]
          ? []
          : items.filter(
              (r) =>
                r.status !== 'DELETED' &&
                r.status !== 'ARCHIVED' &&
                r.agentSyncStatus === 'SYNC_PENDING' &&
                !blockedPollResourceIds.has(r.id)
            )
      ),
    [resourcesByKb, loadingKbIds, blockedPollResourceIds]
  );

  const pendingSignature = useMemo(
    () => pendingResources.map((r) => `${r.knowledgeBaseId}:${r.id}`).sort().join(','),
    [pendingResources]
  );

  const handleRetryResourcePoll = useCallback(() => {
    setPollFailureCount(0);
    setPollPausedError(null);
    setPollTick((t) => t + 1);
  }, []);

  // Refresh individual active pending resources with bounded backoff, 403 stop+revalidate,
  // and external delete/archive convergence (F01-F04).
  useEffect(() => {
    if (!pendingResources.length || pollPausedError) return;
    const MAX_POLL_CONSECUTIVE_FAILURES = 3;
    const delayMs =
      pollFailureCount === 0 ? 2500 : Math.min(2500 * 2 ** pollFailureCount, 20000);
    const controller = new AbortController();
    const { signal } = controller;
    const keySnapshot = headKey;

    const poll = async () => {
      const changed = new Map<string, Resource>();
      const removedIds = new Set<string>();
      const invalidPreviewIds = new Set<string>();
      const counts = new Map<string, KnowledgeBase>();
      const kbsToRefreshCounts = new Set<string>();
      const stale = new Set<string>();
      const forbiddenIds = new Set<string>();
      let sawForbidden = false;
      let anySucceeded = false;
      let transientError: PlatformApiError | null = null;

      for (let i = 0; i < pendingResources.length && !signal.aborted; i += 4) {
        await Promise.all(
          pendingResources.slice(i, i + 4).map(async (r) => {
            try {
              const fresh = await api.getResource(r.id, signal);
              if (signal.aborted) return;
              anySucceeded = true;
              if (fresh.id === r.id && fresh.knowledgeBaseId === r.knowledgeBaseId) {
                if (fresh.status === 'DELETED') {
                  removedIds.add(r.id);
                  invalidPreviewIds.add(r.id);
                  kbsToRefreshCounts.add(r.knowledgeBaseId);
                } else if (fresh.status === 'ARCHIVED') {
                  changed.set(r.id, fresh);
                  invalidPreviewIds.add(r.id);
                  kbsToRefreshCounts.add(r.knowledgeBaseId);
                } else {
                  changed.set(r.id, fresh);
                  if (fresh.agentSyncStatus !== 'SYNC_PENDING') {
                    kbsToRefreshCounts.add(r.knowledgeBaseId);
                  }
                }
              }
            } catch (e) {
              if (signal.aborted || isAbortError(e)) return;
              const apiErr = toPlatformApiError(e);
              if (apiErr.status === 404) {
                anySucceeded = true;
                removedIds.add(r.id);
                invalidPreviewIds.add(r.id);
                stale.add(r.knowledgeBaseId);
                kbsToRefreshCounts.add(r.knowledgeBaseId);
              } else if (apiErr.status === 403) {
                sawForbidden = true;
                forbiddenIds.add(r.id);
                invalidPreviewIds.add(r.id);
              } else {
                transientError = transientError ?? apiErr;
              }
            }
          })
        );
      }

      if (signal.aborted || currentHeadKeyRef.current !== keySnapshot) return;

      for (const id of kbsToRefreshCounts) {
        if (signal.aborted || currentHeadKeyRef.current !== keySnapshot) return;
        try {
          const kb = await api.getKnowledgeBase(id, signal);
          if (signal.aborted || currentHeadKeyRef.current !== keySnapshot) return;
          if (kb.id === id && kb.spaceId === spaceId && kb.status === 'ACTIVE') {
            counts.set(id, kb);
          } else {
            stale.add(id);
          }
        } catch (e) {
          if (signal.aborted || isAbortError(e)) return;
          const apiErr = toPlatformApiError(e);
          if (apiErr.status === 403) {
            sawForbidden = true;
          } else {
            stale.add(id);
          }
        }
      }

      if (signal.aborted || currentHeadKeyRef.current !== keySnapshot) return;

      if (counts.size) {
        setHeadState((prev) =>
          prev.key !== keySnapshot
            ? prev
            : {
                ...prev,
                knowledgeBases: prev.knowledgeBases.map((kb) => counts.get(kb.id) ?? kb),
              }
        );
      }

      if (changed.size || removedIds.size) {
        setResourcesByKb((prev) => {
          const next = { ...prev };
          for (const id of new Set(pendingResources.map((r) => r.knowledgeBaseId))) {
            if (!next[id]) continue;
            next[id] = next[id]
              .filter((r) => !removedIds.has(r.id))
              .map((r) => changed.get(r.id) ?? r);
          }
          return next;
        });
      }

      if (invalidPreviewIds.size) {
        setReaderPreview((prev) => {
          if (prev && invalidPreviewIds.has(prev.resourceId)) {
            setStudioTab((curr) => (curr === 'reader' ? 'studio' : curr));
            return null;
          }
          return prev;
        });
      }

      if (sawForbidden) {
        if (forbiddenIds.size) {
          setBlockedPollResourceIds((prev) => {
            const next = new Set(prev);
            for (const id of forbiddenIds) next.add(id);
            return next;
          });
        }
        setHeadReloadTick((t) => t + 1);
        void refreshActor();
        return;
      }

      if (stale.size) {
        for (const id of stale) handleRequestLoadKbResources(id, true);
        setHeadRefreshTick((tick) => tick + 1);
      }

      const stillPending = pendingResources.some((r) => {
        if (removedIds.has(r.id) || forbiddenIds.has(r.id)) return false;
        const fresh = changed.get(r.id);
        if (!fresh) return true;
        return (
          fresh.status !== 'DELETED' &&
          fresh.status !== 'ARCHIVED' &&
          fresh.agentSyncStatus === 'SYNC_PENDING'
        );
      });

      if (!anySucceeded && transientError) {
        const nextFails = pollFailureCount + 1;
        setPollFailureCount(nextFails);
        if (nextFails >= MAX_POLL_CONSECUTIVE_FAILURES) {
          setPollPausedError(transientError);
        } else if (stillPending) {
          setPollTick((t) => t + 1);
        }
        return;
      }

      if (pollFailureCount !== 0) {
        setPollFailureCount(0);
      }
      if (stillPending) {
        setPollTick((t) => t + 1);
      }
    };

    const timer = window.setTimeout(() => void poll(), delayMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    api,
    spaceId,
    headKey,
    pendingSignature,
    pollTick,
    pollFailureCount,
    pollPausedError,
    handleRequestLoadKbResources,
    refreshActor,
  ]);

  // Notes CRUD helpers
  const handleCreateNote = useCallback(
    (draft: {
      title: string;
      content: string;
      sourceType: NotebookNote['sourceType'];
      sourceTaskId?: string | null;
      sourceQuestion?: string | null;
      citations?: NotebookNote['citations'];
    }) => {
      const now = new Date().toISOString();
      const newNote: NotebookNote = {
        id: createClientItemId('note'),
        title: draft.title.trim() || '未命名笔记',
        content: draft.content,
        sourceType: draft.sourceType,
        sourceTaskId: draft.sourceTaskId ?? null,
        sourceQuestion: draft.sourceQuestion ?? null,
        citations: draft.citations ?? [],
        createdAt: now,
        updatedAt: now,
      };
      return mutateNotes((items) =>
        newNote.sourceType === 'ANSWER' && newNote.sourceTaskId &&
          items.some(n => n.sourceTaskId === newNote.sourceTaskId) ? items : [newNote, ...items]
      );
    },
    [mutateNotes]
  );

  const handleUpdateNote = useCallback(
    (expected: NotebookNote, patch: { title: string; content: string }) =>
      mutateNotes(items => replaceNote(items, expected, {
        ...expected, ...patch, updatedAt: new Date().toISOString()
      })), [mutateNotes]
  );

  const handleDeleteNote = useCallback(
    (note: NotebookNote) => mutateNotes(items => replaceNote(items, note)), [mutateNotes]
  );

  const handleUpsertArtifact = useCallback(
    (artifact: StudioArtifact) => mutateArtifacts(items =>
      items.some(a => a.id === artifact.id)
        ? items.map(a => a.id === artifact.id ? artifact : a)
        : [artifact, ...items]
    ), [mutateArtifacts]
  );

  const handleDeleteArtifact = useCallback(
    (id: string) => mutateArtifacts(items => items.filter(a => a.id !== id)), [mutateArtifacts]
  );

  const handleSaveTurnAsNote = useCallback(
    async (task: Task, summary: string, references: readonly ResultReferenceItem[]) => {
      const alreadySaved = notes.some((n) => n.sourceTaskId === task.id);
      if (!alreadySaved) {
        const title =
          task.input.question.trim().length > 48
            ? `${task.input.question.trim().slice(0, 48)}…`
            : task.input.question.trim() || '问答笔记';
        await handleCreateNote({
          title,
          content: summary,
          sourceType: 'ANSWER',
          sourceTaskId: task.id,
          sourceQuestion: task.input.question,
          citations: toNoteCitations(references),
        });
      }
      setShowStudioPanel(true);
      setStudioTab('notes');
      setMobilePane('studio');
    },
    [handleCreateNote, notes]
  );

  // Authorized full-page citation jump (preserves existing navigation contract)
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

  // Authorized in-place citation preview in Right Column Reader
  const handlePreviewReference = useCallback(
    async (ref: ResultReferenceItem) => {
      if (!ref.knowledgeBaseId || !ref.resourceId || previewingRefId) {
        return;
      }
      const keySnapshot = headKey;
      readerAbortRef.current?.abort();
      const controller = new AbortController();
      readerAbortRef.current = controller;
      setPreviewingRefId(ref.id);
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
              message: '引用目标资源不属于当前授权空间或知识库，已阻止跨空间预览。',
              requestId: 'client-session-ref-preview-auth-check',
              details: [],
            }),
          });
          return;
        }

        const parsed = parseCitationLocation(ref);
        const jumpUrl =
          buildCitationJumpUrl(spaceId, ref) ??
          `/spaces/${spaceId}/knowledge-bases/${ref.knowledgeBaseId}/resources/${ref.resourceId}?tab=content`;
        const locationLabel = parsed.locationLabel ?? '引用原文位置';
        const previewKey = `ref:${ref.id}:${Date.now()}`;

        setShowStudioPanel(true);
        setStudioTab('reader');
        setMobilePane('studio');
        setReaderPreview({
          key: previewKey,
          resourceId: resource.id,
          knowledgeBaseId: resource.knowledgeBaseId,
          resourceName: resource.displayName,
          resourceType: resource.type,
          locationLabel,
          jumpUrl,
          referenceId: ref.id,
          revisionId: ref.sourceRevisionId ?? null,
          relativePath: parsed.filePath ?? resource.latestVersion?.fileName ?? null,
          isHistorical: ref.isHistorical,
          loading: true,
          error: null,
          context: null,
          outline: null,
        });

        let context: ResourceContextReadResponse | null = null;
        let loadError: PlatformApiError | null = null;
        const webEvidence = resource.type === 'WEB_PAGE' && Boolean(parsed.evidenceId);

        try {
          if (!webEvidence && (parsed.page !== null || parsed.lineStart !== null)) {
            const rangeRes = await api.readResourceContext(
              resource.id,
              {
                mode: 'range',
                path: parsed.filePath ?? resource.latestVersion?.fileName ?? null,
                revisionId: ref.sourceRevisionId ?? null,
                pageStart: parsed.page,
                pageEnd: parsed.page,
                lineStart: parsed.lineStart,
                lineEnd: parsed.lineEnd ?? parsed.lineStart,
                maxChars: 6000,
              },
              controller.signal
            );
            if (rangeRes.passages.length > 0) {
              context = rangeRes;
            }
          }
          if (!context && parsed.evidenceId) {
            context = await api.readResourceContext(
              resource.id,
              {
                mode: webEvidence ? 'parent' : 'surrounding',
                evidenceId: parsed.evidenceId,
                revisionId: ref.sourceRevisionId ?? null,
                window: 1,
                maxChars: 6000,
              },
              controller.signal
            );
          }
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          loadError = toPlatformApiError(err);
        }

        let outline: ResourceOutlineResponse | null = null;
        try {
          outline = await api.getResourceOutline(
            resource.id,
            { revisionId: ref.sourceRevisionId ?? undefined, maxDepth: 3, limit: 24 },
            controller.signal
          );
        } catch {
          // Best-effort outline
        }

        if (!controller.signal.aborted && currentHeadKeyRef.current === keySnapshot) {
          setReaderPreview((prev) =>
            prev && prev.key === previewKey
              ? { ...prev, loading: false, error: loadError, context, outline }
              : prev
          );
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
          setPreviewingRefId(null);
        }
      }
    },
    [api, headKey, previewingRefId, spaceId]
  );

  // Inspect a source from Left Panel or Mind Map node in Right Column Reader
  const openResourceInReader = useCallback(
    async (options: {
      resourceId: string;
      knowledgeBaseId: string;
      resourceName: string;
      resourceType?: Resource['type'];
      relativePath?: string | null;
      page?: number | null;
      lineStart?: number | null;
      lineEnd?: number | null;
      evidenceId?: string | null;
      notReadableReason?: string | null;
    }) => {
      const keySnapshot = headKey;
      readerAbortRef.current?.abort();
      const controller = new AbortController();
      readerAbortRef.current = controller;

      const previewKey = `res:${options.resourceId}:${Date.now()}`;
      const jumpUrl = readerJumpUrl(
        `/spaces/${spaceId}/knowledge-bases/${options.knowledgeBaseId}/resources/${options.resourceId}?tab=content`,
        {
          path: options.relativePath ?? null,
          pageStart: options.page ?? null,
          lineStart: options.lineStart ?? null,
          lineEnd: options.lineEnd ?? null,
          evidenceId: options.evidenceId ?? null,
        }
      );
      const initialLabel = options.page
        ? `第 ${options.page} 页`
        : options.lineStart
          ? `第 ${options.lineStart} 行`
          : '文档概览';

      setShowStudioPanel(true);
      setStudioTab('reader');
      setMobilePane('studio');

      if (options.notReadableReason) {
        setReaderPreview({
          key: previewKey,
          resourceId: options.resourceId,
          knowledgeBaseId: options.knowledgeBaseId,
          resourceName: options.resourceName,
          resourceType: options.resourceType,
          locationLabel: initialLabel,
          jumpUrl,
          relativePath: options.relativePath ?? null,
          loading: false,
          error: null,
          context: null,
          outline: null,
          emptyNotice: options.notReadableReason,
        });
        return;
      }

      setReaderPreview({
        key: previewKey,
        resourceId: options.resourceId,
        knowledgeBaseId: options.knowledgeBaseId,
        resourceName: options.resourceName,
        resourceType: options.resourceType,
        locationLabel: initialLabel,
        jumpUrl,
        relativePath: options.relativePath ?? null,
        loading: true,
        error: null,
        context: null,
        outline: null,
      });

      let outline: ResourceOutlineResponse | null = null;
      try {
        outline = await api.getResourceOutline(
          options.resourceId,
          { maxDepth: 3, limit: 24 },
          controller.signal
        );
      } catch {
        // Best-effort outline
      }

      let context: ResourceContextReadResponse | null = null;
      let loadError: PlatformApiError | null = null;
      try {
        if (options.page || options.lineStart) {
          context = await api.readResourceContext(
            options.resourceId,
            {
              mode: 'range',
              path: options.relativePath ?? outline?.documents[0]?.relativePath ?? null,
              pageStart: options.page ?? null,
              pageEnd: options.page ?? null,
              lineStart: options.lineStart ?? null,
              lineEnd: options.lineEnd ?? (options.lineStart ? options.lineStart + 40 : null),
              maxChars: 6000,
            },
            controller.signal
          );
        } else if (options.evidenceId) {
          context = await api.readResourceContext(
            options.resourceId,
            {
              mode: 'surrounding',
              evidenceId: options.evidenceId,
              window: 1,
              maxChars: 6000,
            },
            controller.signal
          );
        } else if (outline && outline.documents.length > 0) {
          const firstDoc = outline.documents[0]!;
          const firstEntry = firstDoc.entries[0];
          if (firstEntry?.page) {
            context = await api.readResourceContext(
              options.resourceId,
              {
                mode: 'range',
                path: firstDoc.relativePath,
                pageStart: firstEntry.page,
                pageEnd: firstEntry.page,
                maxChars: 6000,
              },
              controller.signal
            );
          } else if (firstEntry?.lineStart) {
            context = await api.readResourceContext(
              options.resourceId,
              {
                mode: 'range',
                path: firstDoc.relativePath,
                lineStart: firstEntry.lineStart,
                lineEnd: firstEntry.lineEnd ?? firstEntry.lineStart + 40,
                maxChars: 6000,
              },
              controller.signal
            );
          } else if (firstEntry?.evidenceId) {
            context = await api.readResourceContext(
              options.resourceId,
              {
                mode: 'surrounding',
                evidenceId: firstEntry.evidenceId,
                window: 1,
                maxChars: 6000,
              },
              controller.signal
            );
          }
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        loadError = toPlatformApiError(err);
      }

      if (!controller.signal.aborted && currentHeadKeyRef.current === keySnapshot) {
        setReaderPreview((prev) =>
          prev && prev.key === previewKey
            ? {
                ...prev,
                loading: false,
                error: loadError,
                context,
                outline,
                relativePath:
                  prev.relativePath ?? outline?.documents[0]?.relativePath ?? null,
              }
            : prev
        );
      }
    },
    [api, headKey, spaceId]
  );

  const handleInspectResource = useCallback(
    (resource: Resource, kb: KnowledgeBase) => {
      const isReadable =
        resource.status !== 'DELETED' &&
        (resource.agentSyncStatus === 'SYNCED' ||
          Boolean(resource.sourceMetadata?.kwSourceId) ||
          (mode === 'mock' && resource.agentSyncStatus !== 'NOT_APPLICABLE'));
      const notReadableReason = !isReadable
        ? resource.agentSyncStatus === 'SYNC_PENDING'
          ? '该资料正在建立索引，完成后即可在此预览正文。'
          : resource.agentSyncStatus === 'SYNC_FAILED'
            ? `该资料索引失败：${resource.lastSyncError ?? '请前往完整资料页重试同步。'}`
            : resource.type === 'WEB_PAGE'
              ? '该条目当前仅为网页链接书签，前往完整资料页点击「导入正文」后即可预览与提问。'
              : '该资料尚未完成索引同步，请前往完整资料页触发同步。'
        : null;

      void openResourceInReader({
        resourceId: resource.id,
        knowledgeBaseId: kb.id,
        resourceName: resource.displayName,
        resourceType: resource.type,
        relativePath: resource.latestVersion?.fileName ?? null,
        notReadableReason,
      });
    },
    [mode, openResourceInReader]
  );

  const handleSelectMindMapSourceLink = useCallback(
    (link: MindMapSourceLink) => {
      void openResourceInReader({
        resourceId: link.resourceId,
        knowledgeBaseId: link.knowledgeBaseId,
        resourceName: link.resourceName,
        relativePath: link.relativePath,
        page: link.page,
        lineStart: link.lineStart,
        lineEnd: link.lineEnd,
        evidenceId: link.evidenceId,
      });
    },
    [mode, openResourceInReader]
  );

  const handleReadReaderPassage = useCallback(
    async (req: ResourceContextReadRequest, label: string) => {
      if (!readerPreview) return;
      const targetKey = readerPreview.key;
      const targetResourceId = readerPreview.resourceId;
      readerAbortRef.current?.abort();
      const controller = new AbortController();
      readerAbortRef.current = controller;
      setReaderPreview((prev) =>
        prev && prev.key === targetKey
          ? { ...prev, loading: true, error: null }
          : prev
      );
      try {
        const res = await api.readResourceContext(targetResourceId, req, controller.signal);
        if (controller.signal.aborted) return;
        setReaderPreview((prev) =>
          prev && prev.key === targetKey
            ? { ...prev, loading: false, context: res, locationLabel: label,
                jumpUrl: readerJumpUrl(prev.jumpUrl, req) }
            : prev
        );
      } catch (err) {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setReaderPreview((prev) =>
            prev && prev.key === targetKey
              ? { ...prev, loading: false, error: toPlatformApiError(err) }
              : prev
          );
        }
      }
    },
    [api, readerPreview]
  );

  useEffect(() => {
    const controller = new AbortController();
    headSeqRef.current += 1;
    const mySeq = headSeqRef.current;
    const keySnapshot = headKey;

    setHeadState((prev) =>
      canReuseHead(prev)
        ? { ...prev, key: keySnapshot, explicitScopeError: explicitKbSignature ? prev.explicitScopeError : null }
        : {
            key: keySnapshot,
            status: 'loading',
            space: null,
            session: null,
            knowledgeBases: [],
            explicitScopeError: null,
            error: null,
          }
    );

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
  }, [api, spaceId, sessionId, explicitKbParams, headKey, headRefreshTick, canReuseHead, explicitKbSignature]);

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
    headState.key === headKey || canReuseHead(headState)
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

  const activeKbs = useMemo(
    () => effectiveHead.knowledgeBases.filter((kb) => kb.status === 'ACTIVE'),
    [effectiveHead.knowledgeBases]
  );

  const initialSelectedKbIds = useMemo(
    () => (explicitKbParams.kbIds.length > 0 ? explicitKbParams.kbIds : undefined),
    [explicitKbParams.kbIds]
  );
  const lastTaskKbIds = useMemo(
    () => effectiveTasks.data?.items[0]?.knowledgeBaseIds,
    [effectiveTasks.data]
  );
  const savedScopeIds = useMemo(
    () => readSessionScope(sessionScopeStorageKey),
    [sessionScopeStorageKey, explicitKbSignature]
  );

  const resolvedScope = useMemo(
    () =>
      resolveKbScope({
        active: activeKbs,
        explicit: initialSelectedKbIds,
        error: effectiveHead.explicitScopeError,
        saved: savedScopeIds,
        previous: lastTaskKbIds,
        manual: manualKbIds,
      }),
    [
      activeKbs,
      initialSelectedKbIds,
      effectiveHead.explicitScopeError,
      savedScopeIds,
      lastTaskKbIds,
      manualKbIds,
    ]
  );

  const handleSelectKbIds = useCallback(
    (ids: string[]) => {
      setManualKbIds(ids);
      writeSessionScope(sessionScopeStorageKey, ids);
      if (searchParams.has('kbId')) {
        const next = new URLSearchParams(searchParams);
        next.delete('kbId');
        setSearchParams(next, { replace: true });
      }
      if (previewingRefId || (readerPreview && !ids.includes(readerPreview.knowledgeBaseId))) {
        readerAbortRef.current?.abort();
        setPreviewingRefId(null);
        setReaderPreview(null);
        setStudioTab((curr) => (curr === 'reader' ? 'studio' : curr));
      }
    },
    [sessionScopeStorageKey, searchParams, setSearchParams, readerPreview, previewingRefId]
  );

  const handleSourcesMutated = useCallback(
    (options?: { ensureCheckedKbId?: string; reloadKbId?: string }) => {
      setHeadRefreshTick((t) => t + 1);
      if (options?.reloadKbId) {
        handleRequestLoadKbResources(options.reloadKbId, true);
      }
      if (
        options?.ensureCheckedKbId &&
        !resolvedScope.ids.includes(options.ensureCheckedKbId) &&
        resolvedScope.ids.length < MAX_TASK_KNOWLEDGE_BASES
      ) {
        const nextIds = [...resolvedScope.ids, options.ensureCheckedKbId];
        handleSelectKbIds(nextIds);
      }
    },
    [handleRequestLoadKbResources, resolvedScope.ids, handleSelectKbIds]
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
    return (
      <div style={{ padding: 24 }}>
        <LoadingSkeleton label="正在加载会话..." rows={3} />
      </div>
    );
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page} style={{ padding: 24 }}>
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
    return (
      <div style={{ padding: 24 }}>
        <EmptyState title="未找到会话" description="目标会话不可用或已被移除。" />
      </div>
    );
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

  const savedTaskIds = new Set(notes.map((n) => n.sourceTaskId).filter(Boolean));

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

  const columnsClassName =
    showSourcesPanel && showStudioPanel
      ? nbStyles.columns
      : !showSourcesPanel && showStudioPanel
        ? `${nbStyles.columns} ${nbStyles.columnsNoLeft}`
        : showSourcesPanel && !showStudioPanel
          ? `${nbStyles.columns} ${nbStyles.columnsNoRight}`
          : `${nbStyles.columns} ${nbStyles.columnsCenterOnly}`;

  return (
    <div className={nbStyles.notebookShell} data-testid={`session-detail-${session.id}`}>
      {/* Compact Workspace Top Bar */}
      <header className={nbStyles.topBar}>
        <div className={nbStyles.topBarLeft}>
          <button
            type="button"
            className={`${nbStyles.panelToggleBtn} ${showSourcesPanel ? nbStyles.panelToggleBtnActive : ''}`}
            aria-pressed={showSourcesPanel}
            data-testid="toggle-sources-panel-btn"
            title={showSourcesPanel ? '收起左栏来源清单' : '展开左栏来源清单'}
            onClick={() => setShowSourcesPanel((v) => !v)}
          >
            <IconPanelLeft size={14} />
            <span>来源</span>
          </button>

          <div className={nbStyles.topBarTitleGroup}>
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
                  style={{ padding: '4px 8px', fontSize: '0.88rem' }}
                  value={renameInput}
                  disabled={mutatingSession}
                  onChange={(e) => setRenameInput(e.target.value)}
                />
                <button
                  type="submit"
                  className={styles.btnPrimary}
                  style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                  disabled={mutatingSession || !renameInput.trim()}
                >
                  {mutatingSession ? '保存中...' : '保存'}
                </button>
                <button
                  type="button"
                  className={styles.btnGhost}
                  style={{ padding: '4px 8px', fontSize: '0.8rem' }}
                  disabled={mutatingSession}
                  onClick={() => setRenaming(false)}
                >
                  取消
                </button>
              </form>
            ) : (
              <div className={nbStyles.topBarTitleRow}>
                <h1 className={nbStyles.topBarTitle}>{session.title}</h1>
                {isArchivedSession ? <StatusBadge status={session.status} /> : null}
              </div>
            )}
            <p className={nbStyles.topBarMeta}>
              {space.name} · 更新于{' '}
              <span title={session.updatedAt}>{formatFriendlyTime(session.updatedAt)}</span>
            </p>
          </div>
        </div>

        <div className={nbStyles.topBarRight}>
          {effectiveTasks.data && effectiveTasks.data.total > 5 ? (
            <select
              aria-label="按任务状态筛选"
              className={styles.select}
              style={{ width: 'auto', padding: '5px 8px', fontSize: '0.8rem' }}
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

          <button
            type="button"
            className={`${nbStyles.panelToggleBtn} ${showStudioPanel ? nbStyles.panelToggleBtnActive : ''}`}
            aria-pressed={showStudioPanel}
            data-testid="toggle-studio-panel-btn"
            title={showStudioPanel ? '收起右侧 Studio 与笔记栏' : '展开右侧 Studio 与笔记栏'}
            onClick={() => setShowStudioPanel((v) => !v)}
          >
            <IconPanelRight size={14} />
            <span>Studio{notes.length > 0 ? ` · ${notes.length}` : ''}</span>
          </button>
        </div>
      </header>

      {/* Mobile / Narrow-Screen Segmented Pane Switcher */}
      <nav className={nbStyles.mobileTabBar} aria-label="工作台分栏切换" data-testid="notebook-mobile-tabs">
        <button
          type="button"
          className={`${nbStyles.mobileTabBtn} ${mobilePane === 'sources' ? nbStyles.mobileTabBtnActive : ''}`}
          data-testid="mobile-tab-sources"
          onClick={() => setMobilePane('sources')}
        >
          来源 ({resolvedScope.ids.length})
        </button>
        <button
          type="button"
          className={`${nbStyles.mobileTabBtn} ${mobilePane === 'chat' ? nbStyles.mobileTabBtnActive : ''}`}
          data-testid="mobile-tab-chat"
          onClick={() => setMobilePane('chat')}
        >
          对话
        </button>
        <button
          type="button"
          className={`${nbStyles.mobileTabBtn} ${mobilePane === 'studio' ? nbStyles.mobileTabBtnActive : ''}`}
          data-testid="mobile-tab-studio"
          onClick={() => setMobilePane('studio')}
        >
          Studio{notes.length > 0 ? ` (${notes.length})` : ''}
        </button>
      </nav>

      {/* Three-Column Notebook Body */}
      <div className={columnsClassName}>
        {/* LEFT COLUMN: Sources Panel */}
        {showSourcesPanel ? (
          <NotebookSourcesPanel
            space={space}
            knowledgeBases={knowledgeBases}
            selectedKbIds={resolvedScope.ids}
            explicitScopeBlocked={resolvedScope.blocked}
            resourcesByKb={resourcesByKb}
            loadingKbIds={loadingKbIds}
            incompleteKbIds={incompleteKbIds}
            activeResourceId={readerPreview?.resourceId ?? null}
            onSelectKbIds={handleSelectKbIds}
            onRequestLoadKbResources={handleRequestLoadKbResources}
            onInspectResource={handleInspectResource}
            onSourcesMutated={handleSourcesMutated}
            pollPausedError={pollPausedError}
            onRetryResourcePoll={handleRetryResourcePoll}
            className={mobilePane !== 'sources' ? nbStyles.mobileHidden : undefined}
          />
        ) : null}

        {/* CENTER COLUMN: Conversation Stream & Composer */}
        <div
          className={`${nbStyles.chatColumn} ${mobilePane !== 'chat' ? nbStyles.mobileHidden : ''}`}
        >
          <div className={nbStyles.chatScrollArea}>
            <div className={nbStyles.chatInner}>
              {scopedSessionNotice ? (
                <div className={styles.noticeSuccess} role="status" data-testid="session-detail-notice">
                  {scopedSessionNotice}
                </div>
              ) : null}
              {scopedSessionError ? <ErrorAlert error={scopedSessionError} /> : null}
              {refAuthError && refAuthError.key === headKey ? (
                <ErrorAlert error={refAuthError.error} />
              ) : null}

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
                    在左栏勾选本次检索来源，在下方输入问题即可开始。所有回答均附带可核对的原文出处，也可一键保存为右侧笔记或在 Studio 生成思维导图。
                  </div>
                ) : (
                  <>
                    <div className={styles.editorialStream} data-testid="session-chat-stream">
                      {orderedTurns.map(({ task, view }) => {
                        const result = view.result;
                        const kbNames = task.knowledgeBaseIds.map(
                          (id) => kbNameMap.get(id) ?? '知识库'
                        );
                        const isInsufficient = result?.statusDetail === 'INSUFFICIENT';
                        const isConflicted = result?.statusDetail === 'CONFLICTED';
                        const isSavedAsNote = savedTaskIds.has(task.id);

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
                                <span title={task.updatedAt}>
                                  · {formatFriendlyTime(task.updatedAt)}
                                </span>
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
                                      <strong>不同资料给出了矛盾的结论</strong> —
                                      以下已列出各方原文依据，请结合生效时间与适用范围核对。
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
                                        可在左栏勾选更多知识库，或换个问法再试。
                                      </p>
                                      {canManageSession && !isArchivedSession ? (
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
                                    content={answerText(result.summary)}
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
                                        previewingRefId={previewingRefId}
                                        activePreviewRefId={readerPreview?.referenceId ?? null}
                                        knowledgeBaseNames={kbNameMap}
                                        onOpenReference={(ref) =>
                                          void handleAuthorizedReferenceOpen(ref)
                                        }
                                        onPreviewReference={(ref) =>
                                          void handlePreviewReference(ref)
                                        }
                                      />
                                    </div>
                                  ) : null}

                                  {(result.toolTraces && result.toolTraces.length > 0) ||
                                  result.intentTrace ? (
                                    <InvestigationTracePanel
                                      references={result.references}
                                      toolTraces={result.toolTraces}
                                      intentTrace={result.intentTrace}
                                      testId={`chat-traces-${task.id}`}
                                    />
                                  ) : null}
                                </>
                              ) : view.status === 'FAILED' ? (() => {
                                const friendlyError = formatTaskErrorMessage(view.error);
                                return (
                                  <div className={styles.noticeWarning}>
                                    <div data-testid="task-error-friendly-message">
                                      <strong>本次回答未能完成</strong>：{friendlyError.summary}
                                    </div>
                                    {friendlyError.technicalDetail ? (
                                      <details
                                        className={styles.hint}
                                        style={{ marginTop: 6 }}
                                        data-testid="task-error-technical-details"
                                      >
                                        <summary style={{ cursor: 'pointer' }}>技术详情</summary>
                                        <div style={{ marginTop: 4, wordBreak: 'break-word' }}>
                                          {friendlyError.technicalDetail}
                                        </div>
                                      </details>
                                    ) : null}
                                    {canManageSession && !isArchivedSession ? (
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
                                );
                              })() : (
                                <div
                                  className={styles.liveProgressBox}
                                  role="status"
                                  aria-live="polite"
                                >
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
                                    <>
                                      <button
                                        type="button"
                                        className={`${styles.subtleActionBtn} ${
                                          isSavedAsNote ? nbStyles.savedNoteBtnActive : ''
                                        }`}
                                        data-testid={`save-note-btn-${task.id}`}
                                        onClick={() =>
                                          void handleSaveTurnAsNote(
                                            task,
                                            result.summary,
                                            result.references
                                          )
                                        }
                                      >
                                        {isSavedAsNote ? (
                                          <>
                                            <IconCheck size={13} />
                                            <span>已存笔记</span>
                                          </>
                                        ) : (
                                          <>
                                            <IconBookmark size={13} />
                                            <span>保存为笔记</span>
                                          </>
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        className={styles.subtleActionBtn}
                                        onClick={() =>
                                          void handleCopyAnswer(task.id, result.summary)
                                        }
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
                                    </>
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

                    {effectiveTasks.data &&
                    effectiveTasks.data.total > effectiveTasks.data.pageSize ? (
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
          </div>

          {/* Bottom Composer Dock */}
          <div className={nbStyles.chatComposerArea}>
            <div className={nbStyles.chatComposerInner}>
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
                  controlledManualIds={manualKbIds}
                  onManualIdsChange={handleSelectKbIds}
                  questionInputRef={questionInputRef}
                  scopeSectionRef={scopeSectionRef}
                  onTaskCreated={handleTaskCreated}
                />
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Studio, Notes & Inline Reader */}
        {showStudioPanel ? (
          <NotebookStudioPanel
            space={space}
            sessionId={session.id}
            sessionTitle={session.title}
            storageIdentity={storageIdentity}
            isArchivedSession={isArchivedSession}
            knowledgeBases={knowledgeBases}
            selectedKbIds={resolvedScope.ids}
            explicitScopeBlocked={resolvedScope.blocked}
            resourcesByKb={resourcesByKb}
            activeTab={studioTab}
            onTabChange={setStudioTab}
            notes={notes}
            noteStorageError={notesCollection.writeError || notesCollection.readError}
            noteConflictError={notesCollection.conflictError}
            onClearNoteStorageError={notesCollection.clearErrors}
            onReloadNotes={notesCollection.reload}
            onCreateNote={handleCreateNote}
            onUpdateNote={handleUpdateNote}
            onDeleteNote={handleDeleteNote}
            artifacts={artifacts}
            studioStorageError={
              artifactsCollection.writeError || artifactsCollection.readError
            }
            onClearStudioStorageError={artifactsCollection.clearErrors}
            onReloadStudio={artifactsCollection.reload}
            onUpsertArtifact={handleUpsertArtifact}
            onDeleteArtifact={handleDeleteArtifact}
            readerPreview={readerPreview}
            onReadReaderPassage={(req, label) => void handleReadReaderPassage(req, label)}
            onSelectMindMapSourceLink={handleSelectMindMapSourceLink}
            onOpenReference={(ref) => void handleAuthorizedReferenceOpen(ref)}
            onPreviewReference={(ref) => void handlePreviewReference(ref)}
            checkingRefId={checkingRefId}
            previewingRefId={previewingRefId}
            onNotePromotedToKb={(kbId) =>
              handleSourcesMutated({ ensureCheckedKbId: kbId, reloadKbId: kbId })
            }
            className={mobilePane !== 'studio' ? nbStyles.mobileHidden : undefined}
          />
        ) : null}
      </div>
    </div>
  );
}
