import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import {
  createTaskViewState,
  isTerminalStatus,
  runTaskEventStream,
} from '../api/taskEvents';
import type {
  KnowledgeBase,
  Resource,
  ResourceContextReadRequest,
  ResourceContextReadResponse,
  ResourceOutlineResponse,
  ResultReferenceItem,
  Space,
  Task,
} from '../api/types';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import pageStyles from '../pages/Pages.module.css';
import { formatFriendlyTime } from '../utils/format';
import {
  buildOutlineMindMap,
  parseMarkdownToMindMap,
  type MindMapNode,
  type MindMapSourceLink,
} from '../utils/mindMap';
import {
  buildNoteMarkdownExport,
  createClientItemId,
  sanitizeNoteFileName,
  toNoteCitations,
  type NotebookNote,
  type StudioArtifact,
  type StudioArtifactKind,
} from '../utils/notebookNotes';
import {
  IconBookmark,
  IconCheck,
  IconCopy,
  IconDownload,
  IconFileText,
  IconNetwork,
  IconPlus,
  IconSparkles,
  IconUpload,
} from './Icons';
import { CitationSourceList } from './InvestigationTracePanel';
import { MarkdownContent } from './MarkdownContent';
import { MindMapView } from './MindMapView';
import styles from './NotebookWorkspace.module.css';
import { ResultStatusDetailBadge, TaskStatusBadge } from './RoleBadge';
import { ErrorAlert, LoadingSkeleton } from './StatusFeedback';

export type StudioTabId = 'studio' | 'notes' | 'reader';

export interface ReaderPreviewState {
  key: string;
  resourceId: string;
  knowledgeBaseId: string;
  resourceName: string;
  resourceType?: Resource['type'];
  locationLabel: string;
  jumpUrl: string;
  referenceId?: string | null;
  revisionId?: string | null;
  relativePath?: string | null;
  isHistorical?: boolean | null;
  loading: boolean;
  error: PlatformApiError | null;
  context: ResourceContextReadResponse | null;
  outline: ResourceOutlineResponse | null;
  emptyNotice?: string | null;
}

export interface NotebookStudioPanelProps {
  space: Space;
  sessionId: string;
  sessionTitle: string;
  isArchivedSession: boolean;
  knowledgeBases: KnowledgeBase[];
  selectedKbIds: string[];
  explicitScopeBlocked: boolean;
  resourcesByKb: Readonly<Record<string, Resource[]>>;
  activeTab: StudioTabId;
  onTabChange: (tab: StudioTabId) => void;
  notes: NotebookNote[];
  onCreateNote: (note: {
    title: string;
    content: string;
    sourceType: NotebookNote['sourceType'];
    sourceTaskId?: string | null;
    sourceQuestion?: string | null;
    citations?: NotebookNote['citations'];
  }) => void;
  onUpdateNote: (noteId: string, patch: { title: string; content: string }) => void;
  onDeleteNote: (noteId: string) => void;
  artifacts: StudioArtifact[];
  onUpsertArtifact: (artifact: StudioArtifact) => void;
  onDeleteArtifact: (artifactId: string) => void;
  readerPreview: ReaderPreviewState | null;
  onReadReaderPassage: (req: ResourceContextReadRequest, label: string) => void;
  onSelectMindMapSourceLink: (link: MindMapSourceLink) => void;
  onOpenReference: (ref: ResultReferenceItem) => void;
  onPreviewReference: (ref: ResultReferenceItem) => void;
  checkingRefId: string | null;
  previewingRefId: string | null;
  onNotePromotedToKb: (kbId: string) => void;
  className?: string;
}

interface StudioToolPreset {
  kind: Exclude<StudioArtifactKind, 'mind-map'>;
  title: string;
  description: string;
  operation: 'QNA' | 'INVESTIGATION';
  prompt: string;
}

const STUDIO_TOOL_PRESETS: readonly StudioToolPreset[] = [
  {
    kind: 'study-guide',
    title: '学习指南',
    description: '提炼核心概念、重点结论与自测要点',
    operation: 'QNA',
    prompt:
      '请严格基于当前所选知识库中的资料，整理一份结构化「学习指南」：包含（1）核心主题与关键概念定义、（2）重要结论或规则要点、（3）3～5 个帮助复习的自测思考题与简要提示。仅陈述资料中可核实的事实。',
  },
  {
    kind: 'briefing',
    title: '专题简报',
    description: '生成执行摘要、关键数据与条款索引',
    operation: 'QNA',
    prompt:
      '请严格基于当前所选知识库中的资料，撰写一份「专题简报」：包含（1）一句话核心结论、（2）关键事实/指标/规则清单、（3）仍需关注的边界条件或未覆盖项。不得编造未出现在资料中的数字。',
  },
  {
    kind: 'faq',
    title: '常见问题',
    description: '归纳高频疑问及带原文依据的解答',
    operation: 'QNA',
    prompt:
      '请严格基于当前所选知识库中的资料，整理 4～6 组最常见的「问答清单（FAQ）」，每个问题给出简洁准确的回答，并只保留资料中明确支持的依据。',
  },
  {
    kind: 'conflict-check',
    title: '冲突与差异核查',
    description: '深度对比跨资料或跨版本的不一致处',
    operation: 'INVESTIGATION',
    prompt:
      '请对比当前所选知识库中的多份资料或不同版本，排查是否存在口径矛盾、参数/期限/规则差异或版本演进变化；如发现差异请分别列出各方原文依据，如完全一致也请说明核查结论。',
  },
];

const AI_MINDMAP_PROMPT =
  '请严格基于当前所选知识库中的资料，输出一份用于绘制思维导图的层级大纲。要求：使用 Markdown 二级标题（##）表示一级主题分支，使用缩进无序列表（- /   -）表示下级子主题与关键事实节点，总计 3～6 个主分支，每个节点尽量简明扼要（不超过 28 字），不得编造资料中不存在的内容。';

export function NotebookStudioPanel({
  space,
  sessionId,
  sessionTitle,
  isArchivedSession,
  knowledgeBases,
  selectedKbIds,
  explicitScopeBlocked,
  resourcesByKb,
  activeTab,
  onTabChange,
  notes,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  artifacts,
  onUpsertArtifact,
  onDeleteArtifact,
  readerPreview,
  onReadReaderPassage,
  onSelectMindMapSourceLink,
  onOpenReference,
  onPreviewReference,
  checkingRefId,
  previewingRefId,
  onNotePromotedToKb,
  className,
}: NotebookStudioPanelProps): React.ReactElement {
  const { api, mode } = useAppContext();

  const activeKbs = useMemo(
    () => knowledgeBases.filter((kb) => kb.status === 'ACTIVE'),
    [knowledgeBases]
  );
  const selectedActiveKbs = useMemo(() => {
    const selectedSet = new Set(selectedKbIds);
    return activeKbs.filter((kb) => selectedSet.has(kb.id));
  }, [activeKbs, selectedKbIds]);

  const canWrite = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';
  const canPromote = canWrite && !isArchivedSession && activeKbs.length > 0;
  const canLaunchStudioTask =
    canWrite && !isArchivedSession && !explicitScopeBlocked && selectedKbIds.length > 0;

  // Mind Map state (Outline mode or AI mode)
  const [mindMapMode, setMindMapMode] = useState<'outline' | 'ai'>(() =>
    artifacts.some((a) => a.kind === 'mind-map') ? 'ai' : 'outline'
  );
  const [outlineMapRoot, setOutlineMapRoot] = useState<MindMapNode | null>(null);
  const [outlineMapLoading, setOutlineMapLoading] = useState(false);
  const [outlineMapError, setOutlineMapError] = useState<string | null>(null);

  // Studio task execution state
  const [launchingKind, setLaunchingKind] = useState<StudioArtifactKind | null>(null);
  const [studioError, setStudioError] = useState<PlatformApiError | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const streamControllersRef = useRef<Map<string, AbortController>>(new Map());
  const creatingTask = useRef<AbortController | null>(null);
  const freshTasks = useRef(new Map<string, Task>());

  // Notes editor / promote state
  const [creatingNote, setCreatingNote] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteTitle, setEditNoteTitle] = useState('');
  const [editNoteContent, setEditNoteContent] = useState('');
  const [promotingNoteId, setPromotingNoteId] = useState<string | null>(null);
  const [promoteTargetKbId, setPromoteTargetKbId] = useState<string>('');
  const [promotingBusy, setPromotingBusy] = useState(false);
  const [noteActionNotice, setNoteActionNotice] = useState<string | null>(null);
  const [noteActionError, setNoteActionError] = useState<PlatformApiError | null>(null);

  // Reader PDF page jump
  const [readerPdfPage, setReaderPdfPage] = useState('1');
  const readerUrlParams = useMemo(
    () => new URLSearchParams(readerPreview?.jumpUrl.split('?')[1]),
    [readerPreview?.jumpUrl]
  );
  const readerCurrentPage = Number.parseInt(readerUrlParams.get('page') ?? '', 10);
  const readerCitedPage = Number.parseInt(readerUrlParams.get('citedPage') ?? '', 10);
  useEffect(() => {
    setReaderPdfPage(readerUrlParams.get('page') ?? '1');
  }, [readerPreview?.key, readerUrlParams]);

  // Cleanup SSE streams on session change or unmount
  useEffect(() => {
    const controllers = streamControllersRef.current;
    return () => {
      creatingTask.current?.abort();
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
    };
  }, [space.id, sessionId]);

  // A collapsed panel or reloaded page has cached task IDs but no active streams.
  useEffect(() => {
    const controllers = streamControllersRef.current;
    const pending = artifacts.filter((a) => !isTerminalStatus(a.status));
    for (const [id, controller] of controllers) {
      if (!pending.some((a) => a.id === id)) {
        controller.abort();
        controllers.delete(id);
      }
    }
    for (const artifact of pending) {
      if (controllers.has(artifact.id)) continue;
      const controller = new AbortController();
      controllers.set(artifact.id, controller);
      const { signal } = controller;
      const update = (next: ReturnType<typeof createTaskViewState>) => {
        if (signal.aborted) return;
        onUpsertArtifact({
          ...artifact,
          status: next.status,
          statusDetail: next.result?.statusDetail ?? null,
          summary: next.result?.summary ?? '',
          unansweredItems: next.result?.unansweredItems ?? [],
          references: next.result?.references ?? [],
          errorMessage: next.error?.message ?? null,
          updatedAt: new Date().toISOString(),
        });
      };
      const resume = async (task: Task) => {
        if (signal.aborted || task.spaceId !== space.id || task.id !== artifact.taskId) return;
        const initial = createTaskViewState(task);
        update(initial);
        if (!isTerminalStatus(initial.status)) {
          await runTaskEventStream({ api, initial, signal, onState: update, onConnection: () => {} });
        }
      };
      const fresh = freshTasks.current.get(artifact.id);
      freshTasks.current.delete(artifact.id);
      const connect = async () => {
        try {
          await resume(fresh ?? await api.getTask(artifact.taskId, signal));
        } catch (error) {
          if (signal.aborted || isAbortError(error)) return;
          const err = toPlatformApiError(error);
          setStudioError(err);
          if (err.status >= 500 || !err.status || err.status === 429) {
            const timer = window.setTimeout(() => void connect(), 5000);
            signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
          }
        }
      };
      void connect();
    }
  }, [api, artifacts, onUpsertArtifact, space.id]);

  // Reset outline map when session changes
  useEffect(() => {
    setOutlineMapRoot(null);
    setOutlineMapError(null);
    setStudioError(null);
    setStudioNotice(null);
    setCreatingNote(false);
    setEditingNoteId(null);
    setPromotingNoteId(null);
    setNoteActionNotice(null);
    setNoteActionError(null);
  }, [space.id, sessionId]);

  const latestAiMindMapArtifact = useMemo(
    () => artifacts.find((a) => a.kind === 'mind-map') ?? null,
    [artifacts]
  );

  const aiMindMapRoot = useMemo(() => {
    if (!latestAiMindMapArtifact || latestAiMindMapArtifact.status !== 'SUCCEEDED' || !latestAiMindMapArtifact.summary) {
      return null;
    }
    return parseMarkdownToMindMap(sessionTitle || 'AI 主题思维导图', latestAiMindMapArtifact.summary);
  }, [latestAiMindMapArtifact, sessionTitle]);

  const nonMindMapArtifacts = useMemo(
    () => artifacts.filter((a) => a.kind !== 'mind-map'),
    [artifacts]
  );

  const handleBuildOutlineMindMap = useCallback(async () => {
    if (selectedActiveKbs.length === 0) {
      setOutlineMapError('请先在左栏勾选至少一个知识库。');
      return;
    }
    setMindMapMode('outline');
    setOutlineMapLoading(true);
    setOutlineMapError(null);

    try {
      const resolvedResourcesByKb: Record<string, Resource[]> = {};
      for (const kb of selectedActiveKbs.slice(0, 8)) {
        const cached = resourcesByKb[kb.id];
        if (cached && cached.length > 0) {
          resolvedResourcesByKb[kb.id] = cached;
        } else {
          try {
            const res = await api.listResources(kb.id, { includeArchived: false, pageSize: 20 });
            resolvedResourcesByKb[kb.id] = res.items;
          } catch {
            resolvedResourcesByKb[kb.id] = [];
          }
        }
      }

      const syncedCandidates: Resource[] = [];
      for (const kb of selectedActiveKbs.slice(0, 8)) {
        for (const res of resolvedResourcesByKb[kb.id] ?? []) {
          if (
            res.status !== 'DELETED' &&
            res.status !== 'ARCHIVED' &&
            (res.agentSyncStatus === 'SYNCED' ||
              Boolean(res.sourceMetadata?.kwSourceId) ||
              (mode === 'mock' && res.agentSyncStatus !== 'NOT_APPLICABLE'))
          ) {
            syncedCandidates.push(res);
          }
        }
      }

      const outlinesByResource: Record<string, ResourceOutlineResponse> = {};
      await Promise.all(
        syncedCandidates.slice(0, 8).map(async (res) => {
          try {
            const outline = await api.getResourceOutline(res.id, { maxDepth: 3, limit: 24 });
            outlinesByResource[res.id] = outline;
          } catch {
            // Outline fetch is best-effort per resource
          }
        })
      );

      const tree = buildOutlineMindMap({
        rootTitle: sessionTitle || '当前来源知识结构',
        knowledgeBases: selectedActiveKbs.slice(0, 8),
        resourcesByKb: resolvedResourcesByKb,
        outlinesByResource,
      });
      setOutlineMapRoot(tree);
    } catch (err) {
      if (!isAbortError(err)) {
        setOutlineMapError(toPlatformApiError(err).message);
      }
    } finally {
      setOutlineMapLoading(false);
    }
  }, [api, mode, resourcesByKb, selectedActiveKbs, sessionTitle]);

  const handleLaunchStudioTask = useCallback(
    async (options: {
      kind: StudioArtifactKind;
      title: string;
      operation: 'QNA' | 'INVESTIGATION';
      prompt: string;
    }) => {
      if (launchingKind || !canLaunchStudioTask) {
        return;
      }
      setLaunchingKind(options.kind);
      const request = new AbortController();
      creatingTask.current = request;
      setStudioError(null);
      setStudioNotice(null);
      if (options.kind === 'mind-map') {
        setMindMapMode('ai');
      }

      try {
        const created = await api.createTask(
          {
            operation: options.operation,
            spaceId: space.id,
            knowledgeBaseIds: selectedKbIds,
            sessionId: null,
            input: { question: options.prompt },
          },
          generateIdempotencyKey(),
          request.signal
        );
        if (request.signal.aborted) return;

        const artifactId = createClientItemId(`studio-${options.kind}`);
        const initialArtifact: StudioArtifact = {
          id: artifactId,
          kind: options.kind,
          title: options.title,
          taskId: created.id,
          operation: options.operation,
          knowledgeBaseIds: [...selectedKbIds],
          status: created.status,
          statusDetail: created.result?.statusDetail ?? null,
          summary: created.result?.summary ?? '',
          unansweredItems: created.result?.unansweredItems ?? [],
          references: created.result?.references ?? [],
          errorMessage: created.error?.message ?? null,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
        };
        if (!isTerminalStatus(created.status)) freshTasks.current.set(artifactId, created);
        onUpsertArtifact(initialArtifact);
      } catch (err) {
        if (!isAbortError(err)) {
          setStudioError(toPlatformApiError(err));
        }
      } finally {
        setLaunchingKind(null);
      }
    },
    [api, canLaunchStudioTask, launchingKind, onUpsertArtifact, selectedKbIds, space.id]
  );

  const handleCopyText = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch {
      // Ignore clipboard unavailability
    }
  }, []);

  const handleDownloadNote = useCallback((note: NotebookNote) => {
    const markdown = buildNoteMarkdownExport(note);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = sanitizeNoteFileName(note.title);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const handleSaveNewNote = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const content = newNoteContent.trim();
    if (!content) return;
    onCreateNote({
      title: newNoteTitle.trim() || '新建学习笔记',
      content,
      sourceType: 'MANUAL',
    });
    setNewNoteTitle('');
    setNewNoteContent('');
    setCreatingNote(false);
    setNoteActionNotice('已保存新笔记。');
  };

  const handleSaveEditNote = (e: React.FormEvent<HTMLFormElement>, noteId: string) => {
    e.preventDefault();
    if (!editNoteContent.trim()) return;
    onUpdateNote(noteId, {
      title: editNoteTitle.trim() || '未命名笔记',
      content: editNoteContent.trim(),
    });
    setEditingNoteId(null);
    setNoteActionNotice('已更新笔记内容。');
  };

  const handlePromoteNoteToKb = useCallback(
    async (note: NotebookNote) => {
      const targetKb = promoteTargetKbId || selectedKbIds[0] || activeKbs[0]?.id;
      if (!canPromote || !targetKb || promotingBusy || !activeKbs.some((kb) => kb.id === targetKb)) return;
      setPromotingBusy(true);
      setNoteActionError(null);
      setNoteActionNotice(null);
      try {
        const md = buildNoteMarkdownExport(note);
        const fileName = sanitizeNoteFileName(note.title);
        const file = new File([md], fileName, { type: 'text/markdown' });
        const uploaded = await api.uploadFileResource(targetKb, {
          file,
          displayName: note.title.trim() || fileName,
          idempotencyKey: generateIdempotencyKey(),
        });
        setPromotingNoteId(null);
        setNoteActionNotice(`已将笔记「${uploaded.displayName}」存入知识库并开始建立索引。`);
        onNotePromotedToKb(targetKb);
      } catch (err) {
        if (!isAbortError(err)) {
          setNoteActionError(toPlatformApiError(err));
        }
      } finally {
        setPromotingBusy(false);
      }
    },
    [activeKbs, api, canPromote, onNotePromotedToKb, promoteTargetKbId, promotingBusy, selectedKbIds]
  );

  const activeMindMapNode = mindMapMode === 'outline' ? outlineMapRoot : aiMindMapRoot;

  return (
    <aside
      className={`${styles.studioColumn} ${className ?? ''}`}
      aria-label="Studio 笔记与原文面板"
      data-testid="notebook-studio-panel"
    >
      <div className={styles.studioTabHeader} role="tablist" aria-label="右侧功能面板切换">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'studio'}
          data-testid="studio-tab-studio"
          className={`${styles.studioTabBtn} ${activeTab === 'studio' ? styles.studioTabBtnActive : ''}`}
          onClick={() => onTabChange('studio')}
        >
          <IconSparkles size={13} />
          <span>Studio</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'notes'}
          data-testid="studio-tab-notes"
          className={`${styles.studioTabBtn} ${activeTab === 'notes' ? styles.studioTabBtnActive : ''}`}
          onClick={() => onTabChange('notes')}
        >
          <IconBookmark size={13} />
          <span>笔记{notes.length > 0 ? ` (${notes.length})` : ''}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reader'}
          data-testid="studio-tab-reader"
          className={`${styles.studioTabBtn} ${activeTab === 'reader' ? styles.studioTabBtnActive : ''}`}
          onClick={() => onTabChange('reader')}
        >
          <IconFileText size={13} />
          <span>原文</span>
          {readerPreview ? <span className={styles.studioDotIndicator} aria-hidden="true" /> : null}
        </button>
      </div>

      {/* TAB 1: STUDIO (Grounded Mind Map + 4 Study Tools, Zero Audio) */}
      {activeTab === 'studio' ? (
        <div className={styles.studioBody} data-testid="studio-panel-body">
          {studioNotice ? (
            <div className={pageStyles.noticeSuccess} role="status" style={{ fontSize: '0.78rem', padding: '7px 9px' }}>
              {studioNotice}
            </div>
          ) : null}
          {studioError ? <ErrorAlert error={studioError} /> : null}

          {/* Mind Map Card */}
          <section className={styles.studioCard} aria-label="交互式思维导图" data-testid="studio-mindmap-card">
            <div className={styles.studioCardHeader}>
              <h3 className={styles.studioCardTitle}>
                <IconNetwork size={14} />
                <span>思维导图</span>
              </h3>
              <div className={styles.mindMapActionGroup}>
                <button
                  type="button"
                  className={
                    mindMapMode === 'outline' ? pageStyles.btnSecondary : pageStyles.btnGhost
                  }
                  style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                  disabled={outlineMapLoading || selectedActiveKbs.length === 0}
                  data-testid="studio-build-outline-mindmap-btn"
                  onClick={() => void handleBuildOutlineMindMap()}
                >
                  {outlineMapLoading ? '提取中…' : '结构导图'}
                </button>
                <button
                  type="button"
                  className={mindMapMode === 'ai' ? pageStyles.btnPrimary : pageStyles.btnSecondary}
                  style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                  disabled={!canLaunchStudioTask || launchingKind !== null}
                  data-testid="studio-generate-ai-mindmap-btn"
                  onClick={() =>
                    void handleLaunchStudioTask({
                      kind: 'mind-map',
                      title: 'AI 主题思维导图',
                      operation: 'QNA',
                      prompt: AI_MINDMAP_PROMPT,
                    })
                  }
                >
                  {launchingKind === 'mind-map' ? '生成中…' : 'AI 主题导图'}
                </button>
              </div>
            </div>

            {outlineMapError && mindMapMode === 'outline' ? (
              <div className={pageStyles.noticeWarning} style={{ fontSize: '0.76rem', padding: '6px 8px' }}>
                {outlineMapError}
              </div>
            ) : null}

            {mindMapMode === 'ai' &&
            latestAiMindMapArtifact &&
            !isTerminalStatus(latestAiMindMapArtifact.status) ? (
              <div className={pageStyles.liveProgressBox} role="status" style={{ fontSize: '0.78rem' }}>
                <TaskStatusBadge status={latestAiMindMapArtifact.status} />
                <span>正在根据当前勾选来源提炼主题思维导图…</span>
              </div>
            ) : mindMapMode === 'ai' && latestAiMindMapArtifact?.status === 'FAILED' ? (
              <div className={pageStyles.noticeWarning} style={{ fontSize: '0.78rem' }}>
                AI 思维导图生成失败：{latestAiMindMapArtifact.errorMessage ?? '请稍后重试。'}
              </div>
            ) : activeMindMapNode ? (
              <MindMapView
                key={`${mindMapMode}-${activeMindMapNode.label}-${activeMindMapNode.children.length}`}
                root={activeMindMapNode}
                subtitle={mindMapMode === 'outline' ? '来自资料结构目录' : '来自 AI 资料归纳'}
                onSelectSourceLink={onSelectMindMapSourceLink}
                onSaveAsNote={(title, markdown) => {
                  onCreateNote({
                    title,
                    content: markdown,
                    sourceType: 'STUDIO',
                    sourceTaskId:
                      mindMapMode === 'ai' ? latestAiMindMapArtifact?.taskId ?? null : null,
                    citations:
                      mindMapMode === 'ai' && latestAiMindMapArtifact
                        ? toNoteCitations(latestAiMindMapArtifact.references)
                        : [],
                  });
                  setStudioNotice(`已将「${title}」保存到右侧笔记。`);
                }}
              />
            ) : (
              <p className={pageStyles.hint} style={{ fontSize: '0.76rem', margin: 0 }}>
                点击「结构导图」立即基于已勾选来源的真实文档目录绘制可跳转分支树，或点击「AI 主题导图」由知识引擎自动提炼主题脉络。
              </p>
            )}
          </section>

          {/* 4 Grounded Studio Generators (Zero Audio) */}
          <section className={styles.studioCard} aria-label="资料工坊一键工具">
            <div className={styles.studioCardHeader}>
              <h3 className={styles.studioCardTitle}>
                <IconSparkles size={14} />
                <span>资料工坊</span>
              </h3>
              <span className={pageStyles.hint} style={{ fontSize: '0.72rem' }}>
                基于当前 {selectedKbIds.length} 个已选库
              </span>
            </div>

            {!canWrite ? (
              <p className={pageStyles.hint} style={{ fontSize: '0.75rem', margin: 0 }}>
                {space.role === 'VIEWER'
                  ? '只读成员可查看已有资料结构导图与笔记，暂不可触发新的 AI 生成任务。'
                  : '当前空间已归档，暂不可触发新的 AI 生成任务。'}
              </p>
            ) : isArchivedSession ? (
              <p className={pageStyles.hint} style={{ fontSize: '0.75rem', margin: 0 }}>
                当前会话已归档，恢复会话后可继续生成新的 Studio 资料卡片。
              </p>
            ) : selectedKbIds.length === 0 || explicitScopeBlocked ? (
              <p className={pageStyles.hint} style={{ fontSize: '0.75rem', margin: 0 }}>
                请先在左栏勾选至少一个可用知识库。
              </p>
            ) : null}

            <div className={styles.studioToolGrid} data-testid="studio-tool-grid">
              {STUDIO_TOOL_PRESETS.map((preset) => (
                <button
                  key={preset.kind}
                  type="button"
                  className={styles.studioToolTile}
                  disabled={!canLaunchStudioTask || launchingKind !== null}
                  data-testid={`studio-tool-${preset.kind}`}
                  onClick={() =>
                    void handleLaunchStudioTask({
                      kind: preset.kind,
                      title: preset.title,
                      operation: preset.operation,
                      prompt: preset.prompt,
                    })
                  }
                >
                  <span className={styles.studioToolTileTitle}>
                    {launchingKind === preset.kind ? '提交中…' : preset.title}
                  </span>
                  <span className={styles.studioToolTileDesc}>{preset.description}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Generated Studio Artifacts */}
          {nonMindMapArtifacts.length > 0 ? (
            <section className={styles.artifactList} aria-label="Studio 生成结果" data-testid="studio-artifact-list">
              {nonMindMapArtifacts.map((artifact) => (
                <article
                  key={artifact.id}
                  className={styles.artifactCard}
                  data-testid={`studio-artifact-${artifact.kind}`}
                >
                  <div className={styles.studioCardHeader}>
                    <strong style={{ fontSize: '0.84rem' }}>{artifact.title}</strong>
                    <div className={pageStyles.rowActions}>
                      {artifact.statusDetail && artifact.status === 'SUCCEEDED' ? (
                        <ResultStatusDetailBadge detail={artifact.statusDetail} />
                      ) : !isTerminalStatus(artifact.status) ? (
                        <TaskStatusBadge status={artifact.status} />
                      ) : null}
                      <span className={pageStyles.hint} style={{ fontSize: '0.71rem' }}>
                        {formatFriendlyTime(artifact.updatedAt)}
                      </span>
                    </div>
                  </div>

                  {artifact.status === 'SUCCEEDED' ? (
                    <>
                      <div className={styles.artifactBody}>
                        <MarkdownContent content={artifact.summary} />
                      </div>
                      {artifact.references.length > 0 ? (
                        <CitationSourceList
                          references={artifact.references.slice(0, 4)}
                          checkingRefId={checkingRefId}
                          previewingRefId={previewingRefId}
                          activePreviewRefId={readerPreview?.referenceId ?? null}
                          onOpenReference={onOpenReference}
                          onPreviewReference={onPreviewReference}
                          testId={`studio-artifact-refs-${artifact.id}`}
                        />
                      ) : null}
                    </>
                  ) : artifact.status === 'FAILED' ? (
                    <div className={pageStyles.noticeWarning} style={{ fontSize: '0.78rem' }}>
                      生成失败：{artifact.errorMessage ?? '服务处理异常，请稍后重试。'}
                    </div>
                  ) : (
                    <div className={pageStyles.liveProgressBox} role="status" style={{ fontSize: '0.78rem' }}>
                      <span>正在依据所选知识库整理「{artifact.title}」…</span>
                    </div>
                  )}

                  <div className={styles.artifactFooter}>
                    <div className={styles.mindMapActionGroup}>
                      {artifact.status === 'SUCCEEDED' && artifact.summary ? (
                        <>
                          <button
                            type="button"
                            className={pageStyles.subtleActionBtn}
                            onClick={() => {
                              onCreateNote({
                                title: `${artifact.title} · ${sessionTitle}`,
                                content: artifact.summary,
                                sourceType: 'STUDIO',
                                sourceTaskId: artifact.taskId,
                                citations: toNoteCitations(artifact.references),
                              });
                              setStudioNotice(`已将「${artifact.title}」保存为笔记。`);
                            }}
                          >
                            <IconBookmark size={12} />
                            <span>存为笔记</span>
                          </button>
                          <button
                            type="button"
                            className={pageStyles.subtleActionBtn}
                            onClick={() => void handleCopyText(artifact.id, artifact.summary)}
                          >
                            {copiedId === artifact.id ? <IconCheck size={12} /> : <IconCopy size={12} />}
                            <span>{copiedId === artifact.id ? '已复制' : '复制'}</span>
                          </button>
                        </>
                      ) : null}
                      <Link
                        to={`/spaces/${space.id}/tasks/${artifact.taskId}`}
                        className={pageStyles.subtleActionBtn}
                      >
                        详情 →
                      </Link>
                    </div>
                    <button
                      type="button"
                      className={styles.tinyLinkBtn}
                      onClick={() => onDeleteArtifact(artifact.id)}
                    >
                      移除
                    </button>
                  </div>
                </article>
              ))}
            </section>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: NOTES (Saved Answers + Manual Notes + Promote to KB) */}
      {activeTab === 'notes' ? (
        <div className={styles.studioBody} data-testid="studio-notes-panel">
          <div className={styles.studioCardHeader}>
            <span className={pageStyles.hint} style={{ fontSize: '0.76rem' }}>
              对话回答与 Studio 结果均可一键沉淀为笔记
            </span>
            <button
              type="button"
              className={styles.addSourceBtn}
              data-testid="notebook-new-note-btn"
              onClick={() => {
                setCreatingNote((prev) => !prev);
                setNoteActionNotice(null);
              }}
            >
              <IconPlus size={13} />
              <span>新建笔记</span>
            </button>
          </div>

          {noteActionNotice ? (
            <div
              className={pageStyles.noticeSuccess}
              role="status"
              style={{ fontSize: '0.76rem', padding: '7px 9px' }}
              data-testid="notes-panel-notice"
            >
              {noteActionNotice}
            </div>
          ) : null}
          {noteActionError ? <ErrorAlert error={noteActionError} /> : null}

          {creatingNote ? (
            <form
              className={styles.noteForm}
              onSubmit={handleSaveNewNote}
              data-testid="notebook-new-note-form"
            >
              <input
                type="text"
                className={pageStyles.input}
                aria-label="笔记标题"
                placeholder="笔记标题…"
                value={newNoteTitle}
                onChange={(e) => setNewNoteTitle(e.target.value)}
              />
              <textarea
                rows={4}
                required
                className={pageStyles.textarea}
                aria-label="笔记内容"
                placeholder="记录结论、摘录或待办（支持 Markdown）…"
                value={newNoteContent}
                onChange={(e) => setNewNoteContent(e.target.value)}
              />
              <div className={pageStyles.rowActions} style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className={pageStyles.btnGhost}
                  onClick={() => setCreatingNote(false)}
                >
                  取消
                </button>
                <button
                  type="submit"
                  className={pageStyles.btnPrimary}
                  disabled={!newNoteContent.trim()}
                >
                  保存笔记
                </button>
              </div>
            </form>
          ) : null}

          {notes.length === 0 ? (
            <div className={styles.studioCard}>
              <p className={pageStyles.hint} style={{ margin: 0, fontSize: '0.8rem' }}>
                还没有笔记。点击对话回答下方的「保存为笔记」，或点击上方「新建笔记」开始整理。
              </p>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 9 }} data-testid="notebook-notes-list">
              {notes.map((note) => {
                const isEditing = editingNoteId === note.id;
                const isPromoting = canPromote && promotingNoteId === note.id;
                const sourceBadge =
                  note.sourceType === 'ANSWER'
                    ? '来自对话'
                    : note.sourceType === 'STUDIO'
                      ? '来自 Studio'
                      : '手动笔记';

                return (
                  <article
                    key={note.id}
                    className={styles.noteCard}
                    data-testid={`notebook-note-${note.id}`}
                  >
                    {isEditing ? (
                      <form
                        style={{ display: 'grid', gap: 7 }}
                        onSubmit={(e) => handleSaveEditNote(e, note.id)}
                      >
                        <input
                          type="text"
                          className={pageStyles.input}
                          aria-label="编辑笔记标题"
                          value={editNoteTitle}
                          onChange={(e) => setEditNoteTitle(e.target.value)}
                        />
                        <textarea
                          rows={5}
                          required
                          className={pageStyles.textarea}
                          aria-label="编辑笔记内容"
                          value={editNoteContent}
                          onChange={(e) => setEditNoteContent(e.target.value)}
                        />
                        <div className={pageStyles.rowActions} style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className={pageStyles.btnGhost}
                            onClick={() => setEditingNoteId(null)}
                          >
                            取消
                          </button>
                          <button type="submit" className={pageStyles.btnPrimary}>
                            保存修改
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className={styles.noteCardHeader}>
                          <h4 className={styles.noteTitle}>{note.title}</h4>
                          <span className={styles.noteBadge}>{sourceBadge}</span>
                        </div>

                        <div className={styles.notePreview}>
                          <MarkdownContent content={note.content} />
                        </div>

                        {note.citations.length > 0 ? (
                          <div className={styles.noteCitationsRow}>
                            {note.citations.slice(0, 4).map((c) => (
                              <span key={c.id} className={styles.noteCitationChip} title={c.locatorHint ?? c.displayLabel}>
                                {c.displayLabel}
                              </span>
                            ))}
                          </div>
                        ) : null}

                        <div className={styles.artifactFooter}>
                          <div className={styles.mindMapActionGroup}>
                            <button
                              type="button"
                              className={pageStyles.subtleActionBtn}
                              onClick={() => {
                                setEditingNoteId(note.id);
                                setEditNoteTitle(note.title);
                                setEditNoteContent(note.content);
                              }}
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              className={pageStyles.subtleActionBtn}
                              onClick={() => void handleCopyText(note.id, buildNoteMarkdownExport(note))}
                            >
                              {copiedId === note.id ? <IconCheck size={12} /> : <IconCopy size={12} />}
                              <span>{copiedId === note.id ? '已复制' : '复制'}</span>
                            </button>
                            <button
                              type="button"
                              className={pageStyles.subtleActionBtn}
                              onClick={() => handleDownloadNote(note)}
                            >
                              <IconDownload size={12} />
                              <span>.md</span>
                            </button>
                            {canPromote ? (
                              <button
                                type="button"
                                className={pageStyles.subtleActionBtn}
                                data-testid={`promote-note-to-kb-${note.id}`}
                                onClick={() => {
                                  if (isPromoting) {
                                    setPromotingNoteId(null);
                                  } else {
                                    setPromoteTargetKbId(selectedKbIds[0] ?? activeKbs[0]?.id ?? '');
                                    setPromotingNoteId(note.id);
                                  }
                                }}
                              >
                                <IconUpload size={12} />
                                <span>存入资料库</span>
                              </button>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            className={styles.tinyLinkBtn}
                            data-testid={`delete-note-${note.id}`}
                            onClick={() => onDeleteNote(note.id)}
                          >
                            删除
                          </button>
                        </div>

                        {isPromoting ? (
                          <div className={styles.promoteBox}>
                            <select
                              aria-label="选择存入的目标知识库"
                              className={pageStyles.select}
                              style={{ flex: '1 1 130px', padding: '4px 6px', fontSize: '0.78rem' }}
                              value={promoteTargetKbId}
                              disabled={promotingBusy}
                              onChange={(e) => setPromoteTargetKbId(e.target.value)}
                            >
                              {activeKbs.map((kb) => (
                                <option key={kb.id} value={kb.id}>
                                  {kb.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className={pageStyles.btnPrimary}
                              style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                              disabled={promotingBusy || !promoteTargetKbId}
                              data-testid={`confirm-promote-note-${note.id}`}
                              onClick={() => void handlePromoteNoteToKb(note)}
                            >
                              {promotingBusy ? '上传中…' : '确认入库'}
                            </button>
                          </div>
                        ) : null}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 3: INLINE SOURCE & CITATION READER */}
      {activeTab === 'reader' ? (
        <div className={styles.studioBody} data-testid="studio-reader-panel">
          {!readerPreview ? (
            <div className={styles.studioCard}>
              <p className={pageStyles.hint} style={{ margin: 0, fontSize: '0.8rem' }}>
                点击左栏任意资料、导图章节节点，或点击对话引用卡片上的「同屏预览」，即可在此处对照查看原文片段。
              </p>
            </div>
          ) : (
            <section className={styles.studioCard} data-testid="studio-reader-content">
              <div className={styles.studioCardHeader}>
                <div style={{ minWidth: 0 }}>
                  <h3 className={styles.studioCardTitle} style={{ wordBreak: 'break-word' }}>
                    {readerPreview.resourceName}
                  </h3>
                  <p className={pageStyles.hint} style={{ fontSize: '0.73rem', margin: '2px 0 0' }}>
                    {readerPreview.locationLabel}
                    {readerPreview.isHistorical ? ' · 历史版本' : ''}
                  </p>
                </div>
                <Link
                  to={readerPreview.jumpUrl}
                  className={pageStyles.subtleActionBtn}
                  style={{ flexShrink: 0 }}
                >
                  完整页 →
                </Link>
              </div>

              {readerPreview.relativePath?.toLowerCase().endsWith('.pdf') ? (
                <form
                  className={pageStyles.inlineInputRow}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const p = Number.parseInt(readerPdfPage, 10);
                    if (!Number.isFinite(p) || p <= 0) return;
                    onReadReaderPassage(
                      {
                        mode: 'range',
                        path: readerPreview.relativePath ?? null,
                        revisionId: readerPreview.revisionId ?? null,
                        pageStart: p,
                        pageEnd: p,
                        maxChars: 6000,
                      },
                      `第 ${p} 页`
                    );
                  }}
                >
                  <label htmlFor="studio-reader-pdf-page" className={pageStyles.hint} style={{ fontSize: '0.75rem' }}>
                    跳至 PDF 第
                  </label>
                  <input
                    id="studio-reader-pdf-page"
                    type="number"
                    min={1}
                    className={pageStyles.input}
                    style={{ maxWidth: 68, padding: '3px 6px', fontSize: '0.78rem' }}
                    value={readerPdfPage}
                    onChange={(e) => setReaderPdfPage(e.target.value)}
                  />
                  <button
                    type="submit"
                    className={pageStyles.btnSecondary}
                    style={{ padding: '3px 8px', fontSize: '0.75rem' }}
                    disabled={readerPreview.loading}
                  >
                    查看
                  </button>
                  {Number.isFinite(readerCitedPage) &&
                  readerCitedPage > 0 &&
                  readerCitedPage !== readerCurrentPage ? (
                    <button
                      type="button"
                      className={pageStyles.btnGhost}
                      style={{ padding: '3px 6px', fontSize: '0.73rem' }}
                      disabled={readerPreview.loading}
                      onClick={() => {
                        setReaderPdfPage(String(readerCitedPage));
                        onReadReaderPassage(
                          {
                            mode: 'range',
                            path: readerPreview.relativePath ?? null,
                            revisionId: readerPreview.revisionId ?? null,
                            pageStart: readerCitedPage,
                            pageEnd: readerCitedPage,
                            maxChars: 6000,
                          },
                          `第 ${readerCitedPage} 页`
                        );
                      }}
                    >
                      回到引用页（第 {readerCitedPage} 页）
                    </button>
                  ) : null}
                </form>
              ) : null}

              {readerPreview.loading ? (
                <LoadingSkeleton label="正在加载原文片段…" rows={2} />
              ) : readerPreview.error ? (
                <ErrorAlert error={readerPreview.error} />
              ) : readerPreview.emptyNotice ? (
                <p className={pageStyles.hint} style={{ margin: 0, fontSize: '0.78rem' }}>
                  {readerPreview.emptyNotice}
                </p>
              ) : readerPreview.context && readerPreview.context.passages.length > 0 ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  {readerPreview.context.passages.map((p, idx) => (
                    <pre key={`${p.evidenceId ?? 'passage'}-${idx}`} className={styles.readerPre}>
                      {p.text}
                    </pre>
                  ))}
                </div>
              ) : (
                <p className={pageStyles.hint} style={{ margin: 0, fontSize: '0.78rem' }}>
                  点击下方目录章节查看正文，或打开完整资料页使用全文搜索。
                </p>
              )}

              {readerPreview.outline && readerPreview.outline.documents.length > 0 ? (
                <div style={{ display: 'grid', gap: 6, paddingTop: 4, borderTop: '1px solid var(--color-border)' }}>
                  <span className={pageStyles.hint} style={{ fontSize: '0.73rem', fontWeight: 600 }}>
                    快速切换章节
                  </span>
                  <ul className={styles.readerOutlineList}>
                    {readerPreview.outline.documents
                      .flatMap((doc) =>
                        doc.entries.slice(0, 12).map((entry) => ({ doc, entry }))
                      )
                      .slice(0, 14)
                      .map(({ doc, entry }, idx) => (
                        <li key={`${doc.documentId}-${entry.structureId}-${idx}`}>
                          <button
                            type="button"
                            className={styles.readerOutlineBtn}
                            onClick={() => {
                              if (entry.page) {
                                setReaderPdfPage(String(entry.page));
                                onReadReaderPassage(
                                  {
                                    mode: 'range',
                                    path: doc.relativePath,
                                    revisionId: readerPreview.revisionId ?? null,
                                    pageStart: entry.page,
                                    pageEnd: entry.page,
                                    maxChars: 6000,
                                  },
                                  `${entry.title} · 第 ${entry.page} 页`
                                );
                              } else if (entry.lineStart) {
                                onReadReaderPassage(
                                  {
                                    mode: 'range',
                                    path: doc.relativePath,
                                    revisionId: readerPreview.revisionId ?? null,
                                    lineStart: entry.lineStart,
                                    lineEnd: entry.lineEnd ?? entry.lineStart + 40,
                                    maxChars: 6000,
                                  },
                                  `${entry.title} · 第 ${entry.lineStart} 行`
                                );
                              } else if (entry.evidenceId) {
                                onReadReaderPassage(
                                  {
                                    mode: 'surrounding',
                                    evidenceId: entry.evidenceId,
                                    revisionId: readerPreview.revisionId ?? null,
                                    window: 1,
                                    maxChars: 6000,
                                  },
                                  entry.title
                                );
                              }
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {entry.title}
                            </span>
                            <span className={pageStyles.hint} style={{ fontSize: '0.71rem', flexShrink: 0 }}>
                              {entry.page
                                ? `P.${entry.page}`
                                : entry.lineStart
                                  ? `L${entry.lineStart}`
                                  : ''}
                            </span>
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}
            </section>
          )}
        </div>
      ) : null}
    </aside>
  );
}
