import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { GitRefKind, KnowledgeBase, Resource, Space } from '../api/types';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import pageStyles from '../pages/Pages.module.css';
import {
  formatKbReadinessBadge,
  getKbReadiness,
  MAX_TASK_KNOWLEDGE_BASES,
  pickDefaultKbIds,
} from '../utils/kbScope';
import { validateResourceDisplayName } from '../utils/resourceName';
import { ALLOWED_UPLOAD_EXTENSIONS, MAX_UPLOAD_SIZE_BYTES } from '../utils/uploadConstants';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';
import {
  IconChevronDown,
  IconChevronRight,
  IconFile,
  IconGitBranch,
  IconGlobe,
  IconPlus,
  IconRefresh,
} from './Icons';
import { Modal } from './Modal';
import styles from './NotebookWorkspace.module.css';
import { ErrorAlert } from './StatusFeedback';

export interface NotebookSourcesPanelProps {
  space: Space;
  knowledgeBases: KnowledgeBase[];
  selectedKbIds: string[];
  explicitScopeBlocked: boolean;
  resourcesByKb: Readonly<Record<string, Resource[]>>;
  loadingKbIds: Readonly<Record<string, boolean>>;
  incompleteKbIds: Readonly<Record<string, boolean>>;
  activeResourceId: string | null;
  onSelectKbIds: (ids: string[]) => void;
  onRequestLoadKbResources: (kbId: string, force?: boolean) => void;
  onInspectResource: (resource: Resource, kb: KnowledgeBase) => void;
  onSourcesMutated: (options?: { ensureCheckedKbId?: string; reloadKbId?: string }) => void;
  pollPausedError?: PlatformApiError | null;
  onRetryResourcePoll?: () => void;
  className?: string;
}

type AddSourceTab = 'file' | 'web' | 'git';

function ResourceIcon({ type }: { type: Resource['type'] }): React.ReactElement {
  if (type === 'GIT_REPOSITORY') {
    return <IconGitBranch size={13} />;
  }
  if (type === 'WEB_PAGE') {
    return <IconGlobe size={13} />;
  }
  return <IconFile size={13} />;
}

function getResourceSyncDotClass(resource: Resource): string {
  if (resource.status === 'ARCHIVED') {
    return styles.syncDotMuted ?? '';
  }
  if (resource.agentSyncStatus === 'SYNCED') {
    return styles.syncDotReady ?? '';
  }
  if (resource.agentSyncStatus === 'SYNC_PENDING') {
    return styles.syncDotPending ?? '';
  }
  if (resource.agentSyncStatus === 'SYNC_FAILED') {
    return styles.syncDotFailed ?? '';
  }
  return styles.syncDotMuted ?? '';
}

function getResourceSyncLabel(resource: Resource): string {
  if (resource.status === 'ARCHIVED') return '已归档（不参与检索）';
  if (resource.agentSyncStatus === 'SYNCED') return '可提问';
  if (resource.agentSyncStatus === 'SYNC_PENDING') return '索引中';
  if (resource.agentSyncStatus === 'SYNC_FAILED') return '索引失败';
  if (resource.agentSyncStatus === 'SYNC_PENDING_CONTRACT') return '待补同步';
  if (resource.type === 'WEB_PAGE') return '仅保存链接';
  return '暂不可提问';
}

export function NotebookSourcesPanel({
  space,
  knowledgeBases,
  selectedKbIds,
  explicitScopeBlocked,
  resourcesByKb,
  loadingKbIds,
  incompleteKbIds,
  activeResourceId,
  onSelectKbIds,
  onRequestLoadKbResources,
  onInspectResource,
  onSourcesMutated,
  pollPausedError,
  onRetryResourcePoll,
  className,
}: NotebookSourcesPanelProps): React.ReactElement {
  const { api } = useAppContext();

  const activeKbs = useMemo(
    () => knowledgeBases.filter((kb) => kb.status === 'ACTIVE'),
    [knowledgeBases]
  );
  const archivedKbs = useMemo(
    () => knowledgeBases.filter((kb) => kb.status === 'ARCHIVED'),
    [knowledgeBases]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [showAllKbs, setShowAllKbs] = useState(false);
  const [expandedKbIds, setExpandedKbIds] = useState<Record<string, boolean>>({});
  const [showArchivedResourcesByKb, setShowArchivedResourcesByKb] = useState<Record<string, boolean>>({});
  const [showArchivedKbs, setShowArchivedKbs] = useState(false);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<PlatformApiError | null>(null);
  const [mutatingResourceId, setMutatingResourceId] = useState<string | null>(null);

  // Add Source Modal State
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addTab, setAddTab] = useState<AddSourceTab>('file');
  const [targetKbId, setTargetKbId] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDisplayName, setFileDisplayName] = useState('');
  const [webUrl, setWebUrl] = useState('');
  const [webDisplayName, setWebDisplayName] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [repoDisplayName, setRepoDisplayName] = useState('');
  const [repoRefKind, setRepoRefKind] = useState<GitRefKind>('branch');
  const [repoRefName, setRepoRefName] = useState('');
  const [submittingAdd, setSubmittingAdd] = useState(false);
  const [addError, setAddError] = useState<PlatformApiError | null>(null);
  const [addValidation, setAddValidation] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoExpandedSpaceRef = useRef<string>('');

  const canWrite = canWriteSpaceContent(space.role) && space.status === 'ACTIVE';

  // Auto-expand the first few checked KBs for small/medium workspaces so users immediately see sources
  useEffect(() => {
    const spaceKey = `${space.id}:${activeKbs.length}`;
    if (autoExpandedSpaceRef.current === spaceKey) {
      return;
    }
    if (activeKbs.length === 0 || activeKbs.length > 20) {
      return;
    }
    autoExpandedSpaceRef.current = spaceKey;
    const initialIds = (selectedKbIds.length > 0 ? selectedKbIds : activeKbs.map((kb) => kb.id)).slice(0, 3);
    if (initialIds.length > 0) {
      setExpandedKbIds((prev) => {
        const next = { ...prev };
        for (const id of initialIds) {
          next[id] = true;
        }
        return next;
      });
      for (const id of initialIds) {
        onRequestLoadKbResources(id);
      }
    }
  }, [space.id, activeKbs, selectedKbIds, onRequestLoadKbResources]);

  const toggleExpandKb = useCallback(
    (kbId: string) => {
      setExpandedKbIds((prev) => {
        const nextOpen = !prev[kbId];
        if (nextOpen) {
          onRequestLoadKbResources(kbId);
        }
        return { ...prev, [kbId]: nextOpen };
      });
    },
    [onRequestLoadKbResources]
  );

  const toggleKbChecked = useCallback(
    (kbId: string) => {
      setPanelNotice(null);
      if (selectedKbIds.includes(kbId)) {
        onSelectKbIds(selectedKbIds.filter((id) => id !== kbId));
      } else if (selectedKbIds.length >= MAX_TASK_KNOWLEDGE_BASES) {
        setPanelNotice(`单次提问最多选择 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库，请先取消其他勾选。`);
      } else {
        onSelectKbIds([...selectedKbIds, kbId]);
      }
    },
    [selectedKbIds, onSelectKbIds]
  );

  const handleSelectAllKbs = useCallback(() => {
    setPanelNotice(null);
    onSelectKbIds(pickDefaultKbIds(activeKbs));
    if (activeKbs.length > MAX_TASK_KNOWLEDGE_BASES) {
      setPanelNotice(`已为你选中前 ${MAX_TASK_KNOWLEDGE_BASES} 个知识库（单次检索上限）。`);
    }
  }, [activeKbs, onSelectKbIds]);

  const handleClearKbs = useCallback(() => {
    setPanelNotice(null);
    onSelectKbIds([]);
  }, [onSelectKbIds]);

  const openAddModal = useCallback(
    (preferredKbId?: string) => {
      const defaultKb =
        preferredKbId ??
        selectedKbIds[0] ??
        activeKbs[0]?.id ??
        '';
      setTargetKbId(defaultKb);
      setAddTab('file');
      setSelectedFile(null);
      setFileDisplayName('');
      setWebUrl('');
      setWebDisplayName('');
      setRepoUrl('');
      setRepoDisplayName('');
      setRepoRefKind('branch');
      setRepoRefName('');
      setAddError(null);
      setAddValidation(null);
      setAddModalOpen(true);
    },
    [selectedKbIds, activeKbs]
  );

  const handleAddSourceSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (submittingAdd || !targetKbId) {
        return;
      }
      setAddError(null);
      setAddValidation(null);

      if (addTab === 'file') {
        if (!selectedFile) {
          setAddValidation('请先选择要上传的文档或代码文件。');
          return;
        }
        if (!ALLOWED_UPLOAD_EXTENSIONS.some((ext) => selectedFile.name.toLowerCase().endsWith(ext))) {
          setAddValidation('不支持该文件格式，请选择受支持的文档或代码文件。');
          return;
        }
        if (selectedFile.size > MAX_UPLOAD_SIZE_BYTES) {
          setAddValidation('文件大小超过 100 MB 上限，请拆分后再上传。');
          return;
        }
        const nameErr = validateResourceDisplayName(fileDisplayName, { required: false });
        if (nameErr) {
          setAddValidation(nameErr);
          return;
        }
      } else if (addTab === 'web') {
        if (!/^https?:\/\//i.test(webUrl.trim())) {
          setAddValidation('请输入以 http:// 或 https:// 开头的网页地址。');
          return;
        }
        const nameErr = validateResourceDisplayName(webDisplayName, { required: false });
        if (nameErr) {
          setAddValidation(nameErr);
          return;
        }
      } else if (addTab === 'git') {
        if (!/^https:\/\//i.test(repoUrl.trim())) {
          setAddValidation('请输入公开 Git 仓库的 HTTPS 地址。');
          return;
        }
        const nameErr = validateResourceDisplayName(repoDisplayName, { required: false });
        if (nameErr) {
          setAddValidation(nameErr);
          return;
        }
      }

      setSubmittingAdd(true);
      try {
        let created: Resource;
        if (addTab === 'file') {
          created = await api.uploadFileResource(targetKbId, {
            file: selectedFile!,
            displayName: fileDisplayName.trim() || null,
            idempotencyKey: generateIdempotencyKey(),
          });
        } else if (addTab === 'web') {
          created = await api.importWebPage(
            targetKbId,
            {
              url: webUrl.trim(),
              displayName: webDisplayName.trim() || undefined,
            },
            generateIdempotencyKey()
          );
        } else {
          const refName = repoRefName.trim() || null;
          created = await api.registerResource(
            targetKbId,
            {
              type: 'GIT_REPOSITORY',
              displayName:
                repoDisplayName.trim() ||
                repoUrl.trim().replace(/\.git$/i, '').split('/').pop() ||
                'Git 仓库',
              source: {
                url: null,
                repositoryUrl: repoUrl.trim(),
                refKind: repoRefKind,
                refName,
                isPrivate: false,
                branch: repoRefKind === 'branch' ? refName : null,
                revisionHint: repoRefKind !== 'branch' ? refName : null,
              },
            },
            generateIdempotencyKey()
          );
        }

        setAddModalOpen(false);
        setExpandedKbIds((prev) => ({ ...prev, [targetKbId]: true }));
        setPanelNotice(`已添加来源「${created.displayName}」。`);
        setPanelError(null);
        onSourcesMutated({ ensureCheckedKbId: targetKbId, reloadKbId: targetKbId });
      } catch (err) {
        if (!isAbortError(err)) {
          setAddError(toPlatformApiError(err));
        }
      } finally {
        setSubmittingAdd(false);
      }
    },
    [
      api,
      addTab,
      fileDisplayName,
      onSourcesMutated,
      repoDisplayName,
      repoRefKind,
      repoRefName,
      repoUrl,
      selectedFile,
      submittingAdd,
      targetKbId,
      webDisplayName,
      webUrl,
    ]
  );

  const handleToggleResourceArchive = useCallback(
    async (resource: Resource) => {
      if (mutatingResourceId) return;
      const targetStatus =
        resource.status === 'ARCHIVED'
          ? resource.latestVersion
            ? 'STORED'
            : 'REGISTERED'
          : 'ARCHIVED';
      setMutatingResourceId(resource.id);
      setPanelError(null);
      setPanelNotice(null);
      try {
        const updated = await api.updateResource(resource.id, { status: targetStatus });
        setPanelNotice(
          updated.status === 'ARCHIVED'
            ? `已将「${updated.displayName}」移出检索范围（已归档）。`
            : `已恢复「${updated.displayName}」参与检索。`
        );
        onSourcesMutated({ reloadKbId: resource.knowledgeBaseId });
      } catch (err) {
        if (!isAbortError(err)) {
          setPanelError(toPlatformApiError(err));
        }
      } finally {
        setMutatingResourceId(null);
      }
    },
    [api, mutatingResourceId, onSourcesMutated]
  );

  const handleDeleteResource = useCallback(
    async (resource: Resource) => {
      if (mutatingResourceId) return;
      setMutatingResourceId(resource.id);
      setPanelError(null);
      setPanelNotice(null);
      try {
        const deleted = await api.deleteResource(resource.id);
        setPanelNotice(`已删除来源「${deleted.displayName}」。`);
        onSourcesMutated({ reloadKbId: resource.knowledgeBaseId });
      } catch (err) {
        if (!isAbortError(err)) {
          setPanelError(toPlatformApiError(err));
        }
      } finally {
        setMutatingResourceId(null);
      }
    },
    [api, mutatingResourceId, onSourcesMutated]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const [settledQuery, setSettledQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledQuery(normalizedQuery), 300);
    return () => window.clearTimeout(timer);
  }, [normalizedQuery]);

  // Keep initial rendering lazy, but search unopened libraries as well as expanded ones.
  const pendingSearch = useMemo(() => normalizedQuery
    ? activeKbs.filter((kb) => kb.resourceCount > 0 && resourcesByKb[kb.id] === undefined)
    : [], [activeKbs, normalizedQuery, resourcesByKb]);
  useEffect(() => {
    if (!normalizedQuery || settledQuery !== normalizedQuery) return;
    let available = 3 - Object.values(loadingKbIds).filter(Boolean).length;
    for (const kb of pendingSearch) {
      if (available <= 0) break;
      if (loadingKbIds[kb.id]) continue;
      onRequestLoadKbResources(kb.id);
      available--;
    }
  }, [normalizedQuery, settledQuery, loadingKbIds, pendingSearch, onRequestLoadKbResources]);
  const incomplete = activeKbs.filter((kb) => incompleteKbIds[kb.id]);
  const filteredActiveKbs = useMemo(() => {
    if (!normalizedQuery) return activeKbs;
    return activeKbs.filter((kb) => {
      if (kb.name.toLowerCase().includes(normalizedQuery)) {
        return true;
      }
      const resList = resourcesByKb[kb.id] ?? [];
      return resList.some((r) => r.status !== 'DELETED' && r.displayName.toLowerCase().includes(normalizedQuery));
    });
  }, [activeKbs, normalizedQuery, resourcesByKb]);

  const MAX_INITIAL_VISIBLE_KBS = 30;
  const visibleActiveKbs = useMemo(() => {
    if (showAllKbs || normalizedQuery || filteredActiveKbs.length <= MAX_INITIAL_VISIBLE_KBS) {
      return filteredActiveKbs;
    }
    const selectedSet = new Set(selectedKbIds);
    const prioritized = [
      ...filteredActiveKbs.filter((kb) => selectedSet.has(kb.id)),
      ...filteredActiveKbs.filter((kb) => !selectedSet.has(kb.id)),
    ];
    return prioritized.slice(0, MAX_INITIAL_VISIBLE_KBS);
  }, [filteredActiveKbs, normalizedQuery, selectedKbIds, showAllKbs]);
  const hiddenActiveKbCount = filteredActiveKbs.length - visibleActiveKbs.length;

  const selectedSearchableCount = useMemo(() => {
    const selectedSet = new Set(selectedKbIds);
    return activeKbs
      .filter((kb) => selectedSet.has(kb.id))
      .reduce((sum, kb) => sum + getKbReadiness(kb).searchable, 0);
  }, [activeKbs, selectedKbIds]);

  return (
    <aside
      className={`${styles.sourcesColumn} ${className ?? ''}`}
      aria-label="资料来源清单"
      data-testid="notebook-sources-panel"
    >
      <div className={styles.columnHeader}>
        <h2 className={styles.columnTitle}>
          <span>来源</span>
          <span className={styles.columnCountPill} data-testid="sources-selected-count">
            {selectedKbIds.length}/{activeKbs.length}
          </span>
        </h2>

        {canWrite && activeKbs.length > 0 ? (
          <button
            type="button"
            className={styles.addSourceBtn}
            data-testid="notebook-add-source-btn"
            onClick={() => openAddModal()}
          >
            <IconPlus size={13} />
            <span>添加</span>
          </button>
        ) : null}
      </div>

      <div className={styles.sourcesToolbar}>
        <input
          type="search"
          className={styles.compactSearchInput}
          placeholder="筛选知识库或资料…"
          aria-label="筛选来源"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <div className={styles.sourcesQuickRow}>
          <span>勾选即切换检索范围</span>
          <div className={styles.sourcesQuickActions}>
            {activeKbs.length > 0 ? (
              <>
                <button
                  type="button"
                  className={styles.tinyLinkBtn}
                  aria-label="全选可用来源"
                  data-testid="sources-select-all-btn"
                  onClick={handleSelectAllKbs}
                >
                  全选
                </button>
                <button
                  type="button"
                  className={styles.tinyLinkBtn}
                  aria-label="清空来源选择"
                  data-testid="sources-clear-all-btn"
                  onClick={handleClearKbs}
                >
                  清空
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className={styles.sourcesBody}>
        {explicitScopeBlocked ? (
          <div className={pageStyles.noticeWarning} style={{ fontSize: '0.76rem', padding: '7px 9px' }}>
            链接指定的知识库不可用，请手动勾选下方可用知识库以恢复提问。
          </div>
        ) : null}

        {panelNotice ? (
          <div
            className={pageStyles.noticeSuccess}
            role="status"
            style={{ fontSize: '0.76rem', padding: '7px 9px' }}
            data-testid="sources-panel-notice"
          >
            {panelNotice}
          </div>
        ) : null}

        {panelError ? <ErrorAlert error={panelError} /> : null}
        {pollPausedError ? (
          <div
            className={styles.unsavedArtifactBanner}
            role="alert"
            data-testid="sources-poll-paused-alert"
          >
            <span>索引状态刷新连续失败，已暂停自动轮询。</span>
            {onRetryResourcePoll ? (
              <button
                type="button"
                className={pageStyles.btnSecondary}
                style={{ padding: '3px 8px', fontSize: '0.74rem' }}
                data-testid="retry-resource-poll-btn"
                onClick={onRetryResourcePoll}
              >
                重试同步状态
              </button>
            ) : null}
          </div>
        ) : null}
        {pendingSearch.length > 0 && <p role="status">正在筛选资料…</p>}
        {incomplete.map((kb) => (
          <p key={kb.id} role="status">
            「{kb.name}」的资料未完整加载。
            <button type="button" disabled={loadingKbIds[kb.id]}
              onClick={() => onRequestLoadKbResources(kb.id, true)}>重试</button>
          </p>
        ))}

        {activeKbs.length === 0 ? (
          <p className={pageStyles.hint} style={{ padding: '8px 4px' }}>
            当前空间暂无可用知识库，请先前往左侧「知识库」新建。
          </p>
        ) : filteredActiveKbs.length === 0 && !pendingSearch.length && !incomplete.length ? (
          <p className={pageStyles.hint} style={{ padding: '8px 4px' }}>
            没有匹配「{searchQuery}」的来源。
          </p>
        ) : (
          <>
          {visibleActiveKbs.map((kb) => {
            const checked = selectedKbIds.includes(kb.id);
            const expanded = Boolean(expandedKbIds[kb.id] || normalizedQuery);
            const allKbResources = (resourcesByKb[kb.id] ?? []).filter((r) => r.status !== 'DELETED');
            const activeResources = allKbResources.filter((r) => r.status !== 'ARCHIVED');
            const archivedResources = allKbResources.filter((r) => r.status === 'ARCHIVED' &&
              (!normalizedQuery || kb.name.toLowerCase().includes(normalizedQuery) ||
                r.displayName.toLowerCase().includes(normalizedQuery)));
            const visibleActiveResources = normalizedQuery
              ? activeResources.filter(
                  (r) =>
                    r.displayName.toLowerCase().includes(normalizedQuery) ||
                    kb.name.toLowerCase().includes(normalizedQuery)
                )
              : activeResources;
            const isLoadingResources = Boolean(loadingKbIds[kb.id]);
            const showArchivedRes = showArchivedResourcesByKb[kb.id] ?? Boolean(normalizedQuery);

            return (
              <div
                key={kb.id}
                className={`${styles.kbTreeCard} ${checked ? styles.kbTreeCardChecked : ''}`}
                data-testid={`source-kb-item-${kb.id}`}
              >
                <div className={styles.kbTreeRow}>
                  <button
                    type="button"
                    className={styles.kbExpandBtn}
                    aria-expanded={expanded}
                    aria-label={`${expanded ? '收起' : '展开'} ${kb.name} 的资料列表`}
                    data-testid={`source-kb-expand-${kb.id}`}
                    onClick={() => toggleExpandKb(kb.id)}
                  >
                    {expanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                  </button>

                  <label className={styles.kbCheckboxLabel}>
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`选择知识库 ${kb.name}`}
                      data-testid={`source-kb-checkbox-${kb.id}`}
                      onChange={() => toggleKbChecked(kb.id)}
                    />
                    <span className={styles.kbLabelMeta}>
                      <span className={styles.kbName} title={kb.name}>
                        {kb.name}
                      </span>
                      <span className={styles.kbSubMeta}>{formatKbReadinessBadge(kb)}</span>
                    </span>
                  </label>
                </div>

                {expanded ? (
                  <ul className={styles.resourceSubList} data-testid={`source-kb-resources-${kb.id}`}>
                    {isLoadingResources && allKbResources.length === 0 ? (
                      <li className={pageStyles.hint} style={{ fontSize: '0.74rem', padding: '4px' }}>
                        正在加载资料…
                      </li>
                    ) : visibleActiveResources.length === 0 ? (
                      <li className={pageStyles.hint} style={{ fontSize: '0.74rem', padding: '4px' }}>
                        暂无活跃资料
                        {canWrite ? (
                          <>
                            {' · '}
                            <button
                              type="button"
                              className={styles.tinyLinkBtn}
                              onClick={() => openAddModal(kb.id)}
                            >
                              添加资料
                            </button>
                          </>
                        ) : null}
                      </li>
                    ) : (
                      visibleActiveResources.map((res) => {
                        const isMutating = mutatingResourceId === res.id;
                        const rowMenuItems: ActionMenuItem[] = [
                          {
                            key: 'preview',
                            label: '同屏预览原文',
                            onClick: () => onInspectResource(res, kb),
                          },
                          {
                            key: 'detail',
                            label: '打开完整资料页',
                            to: `/spaces/${space.id}/knowledge-bases/${kb.id}/resources/${res.id}`,
                          },
                        ];
                        if (canWrite) {
                          rowMenuItems.push({
                            key: 'archive',
                            label: '归档（移出检索）',
                            disabled: isMutating,
                            dividerBefore: true,
                            testId: `source-archive-res-${res.id}`,
                            onClick: () => void handleToggleResourceArchive(res),
                          });
                          rowMenuItems.push({
                            key: 'delete',
                            label: '删除资料',
                            danger: true,
                            disabled: isMutating,
                            testId: `source-delete-res-${res.id}`,
                            onClick: () => void handleDeleteResource(res),
                          });
                        }

                        return (
                          <li
                            key={res.id}
                            className={`${styles.resourceItemRow} ${
                              activeResourceId === res.id ? styles.resourceItemRowActive : ''
                            }`}
                            data-testid={`source-resource-row-${res.id}`}
                          >
                            <button
                              type="button"
                              className={styles.resourceSelectBtn}
                              title={`${res.displayName} · ${getResourceSyncLabel(res)}（点击在右侧预览原文）`}
                              onClick={() => onInspectResource(res, kb)}
                            >
                              <span
                                className={`${styles.syncDot} ${getResourceSyncDotClass(res)}`}
                                aria-hidden="true"
                              />
                              <ResourceIcon type={res.type} />
                              <span className={styles.resourceName}>{res.displayName}</span>
                            </button>
                            <ActionMenu
                              label={`操作来源 ${res.displayName}`}
                              items={rowMenuItems}
                              triggerTestId={`source-resource-menu-${res.id}`}
                            />
                          </li>
                        );
                      })
                    )}

                    {archivedResources.length > 0 ? (
                      <li style={{ paddingTop: 3 }}>
                        <button
                          type="button"
                          className={styles.tinyLinkBtn}
                          onClick={() =>
                            setShowArchivedResourcesByKb((prev) => ({
                              ...prev,
                              [kb.id]: !showArchivedRes,
                            }))
                          }
                        >
                          {showArchivedRes
                            ? '收起已归档资料'
                            : `已移出检索的资料（${archivedResources.length}）`}
                        </button>
                        {showArchivedRes ? (
                          <ul
                            style={{
                              listStyle: 'none',
                              margin: '4px 0 0',
                              padding: 0,
                              display: 'grid',
                              gap: 3,
                            }}
                          >
                            {archivedResources.map((res) => (
                              <li
                                key={res.id}
                                className={styles.resourceItemRow}
                                style={{ opacity: 0.72 }}
                              >
                                <span className={styles.resourceSelectBtn}>
                                  <span className={`${styles.syncDot} ${styles.syncDotMuted}`} />
                                  <span className={styles.resourceName}>{res.displayName}</span>
                                </span>
                                {canWrite ? (
                                  <button
                                    type="button"
                                    className={styles.tinyLinkBtn}
                                    disabled={mutatingResourceId === res.id}
                                    data-testid={`source-restore-res-${res.id}`}
                                    onClick={() => void handleToggleResourceArchive(res)}
                                  >
                                    恢复
                                  </button>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            );
          })}
          {hiddenActiveKbCount > 0 ? (
            <button
              type="button"
              className={styles.tinyLinkBtn}
              style={{ padding: '4px 6px', textAlign: 'left' }}
              onClick={() => setShowAllKbs(true)}
            >
              展开其余 {hiddenActiveKbCount} 个知识库…
            </button>
          ) : null}
          </>
        )}

        {archivedKbs.length > 0 ? (
          <div style={{ marginTop: 4 }}>
            <button
              type="button"
              className={styles.tinyLinkBtn}
              aria-expanded={showArchivedKbs}
              onClick={() => setShowArchivedKbs((prev) => !prev)}
            >
              {showArchivedKbs ? '隐藏已归档知识库' : `已归档知识库（${archivedKbs.length}）`}
            </button>
            {showArchivedKbs ? (
              <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>
                {archivedKbs.map((kb) => (
                  <div key={kb.id} className={styles.archivedKbRow}>
                    <input type="checkbox" checked={false} disabled aria-label={`${kb.name} 已归档`} />
                    <span>{kb.name}（已归档）</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className={styles.sourcesFooter}>
        <span>
          已选 {selectedKbIds.length} 库 · {selectedSearchableCount} 份可提问
        </span>
        <button
          type="button"
          className={styles.tinyLinkBtn}
          aria-label="刷新来源状态"
          title="刷新知识库与资料索引状态"
          onClick={() => {
            onSourcesMutated();
            for (const kbId of Object.keys(expandedKbIds)) {
              if (expandedKbIds[kbId]) {
                onRequestLoadKbResources(kbId, true);
              }
            }
          }}
        >
          <IconRefresh size={13} />
        </button>
      </div>

      {/* Add Source Modal */}
      <Modal
        open={addModalOpen}
        title="向当前工作台添加资料来源"
        onClose={() => {
          if (!submittingAdd) setAddModalOpen(false);
        }}
        testId="notebook-add-source-modal"
      >
        <div className={styles.modalTabRow} role="tablist" aria-label="添加来源类型">
          <button
            type="button"
            role="tab"
            aria-selected={addTab === 'file'}
            className={`${styles.modalTabBtn} ${addTab === 'file' ? styles.modalTabBtnActive : ''}`}
            onClick={() => {
              setAddTab('file');
              setAddError(null);
              setAddValidation(null);
            }}
          >
            上传文件
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={addTab === 'web'}
            className={`${styles.modalTabBtn} ${addTab === 'web' ? styles.modalTabBtnActive : ''}`}
            onClick={() => {
              setAddTab('web');
              setAddError(null);
              setAddValidation(null);
            }}
          >
            导入网页正文
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={addTab === 'git'}
            className={`${styles.modalTabBtn} ${addTab === 'git' ? styles.modalTabBtnActive : ''}`}
            onClick={() => {
              setAddTab('git');
              setAddError(null);
              setAddValidation(null);
            }}
          >
            公开 Git 仓库
          </button>
        </div>

        <form className={pageStyles.form} onSubmit={(e) => void handleAddSourceSubmit(e)}>
          <div className={pageStyles.field}>
            <label htmlFor="notebook-add-target-kb" className={pageStyles.label}>
              目标知识库
            </label>
            <select
              id="notebook-add-target-kb"
              className={pageStyles.select}
              value={targetKbId}
              disabled={submittingAdd}
              onChange={(e) => setTargetKbId(e.target.value)}
            >
              {activeKbs.map((kb) => (
                <option key={kb.id} value={kb.id}>
                  {kb.name}
                </option>
              ))}
            </select>
          </div>

          {addTab === 'file' ? (
            <React.Fragment key="add-tab-file">
              <div className={pageStyles.field}>
                <label htmlFor="notebook-add-file-input" className={pageStyles.label}>
                  选择文件（支持 {ALLOWED_UPLOAD_EXTENSIONS.join(' / ')}）
                </label>
                <input
                  ref={fileInputRef}
                  id="notebook-add-file-input"
                  type="file"
                  accept={ALLOWED_UPLOAD_EXTENSIONS.join(',')}
                  disabled={submittingAdd}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setSelectedFile(file);
                    setAddValidation(null);
                  }}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="notebook-add-file-name" className={pageStyles.label}>
                  显示名称（可选）
                </label>
                <input
                  id="notebook-add-file-name"
                  type="text"
                  className={pageStyles.input}
                  placeholder="留空则使用原文件名"
                  value={fileDisplayName}
                  disabled={submittingAdd}
                  onChange={(e) => setFileDisplayName(e.target.value)}
                />
              </div>
            </React.Fragment>
          ) : addTab === 'web' ? (
            <React.Fragment key="add-tab-web">
              <div className={pageStyles.field}>
                <label htmlFor="notebook-add-web-url" className={pageStyles.label}>
                  网页地址（自动抓取正文并建立索引）
                </label>
                <input
                  id="notebook-add-web-url"
                  type="url"
                  required
                  className={pageStyles.input}
                  placeholder="https://example.com/article"
                  value={webUrl}
                  disabled={submittingAdd}
                  onChange={(e) => {
                    setWebUrl(e.target.value);
                    setAddValidation(null);
                  }}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="notebook-add-web-name" className={pageStyles.label}>
                  资料名称（可选）
                </label>
                <input
                  id="notebook-add-web-name"
                  type="text"
                  className={pageStyles.input}
                  placeholder="留空则自动提取网页标题"
                  value={webDisplayName}
                  disabled={submittingAdd}
                  onChange={(e) => setWebDisplayName(e.target.value)}
                />
              </div>
            </React.Fragment>
          ) : (
            <React.Fragment key="add-tab-git">
              <div className={pageStyles.field}>
                <label htmlFor="notebook-add-repo-url" className={pageStyles.label}>
                  公开 Git 仓库地址
                </label>
                <input
                  id="notebook-add-repo-url"
                  type="url"
                  required
                  className={pageStyles.input}
                  placeholder="https://github.com/owner/repo.git"
                  value={repoUrl}
                  disabled={submittingAdd}
                  onChange={(e) => {
                    setRepoUrl(e.target.value);
                    setAddValidation(null);
                  }}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="notebook-add-repo-name" className={pageStyles.label}>
                  资料名称（可选）
                </label>
                <input
                  id="notebook-add-repo-name"
                  type="text"
                  className={pageStyles.input}
                  placeholder="例如：octocat/Hello-World 或 核心后端仓库"
                  value={repoDisplayName}
                  disabled={submittingAdd}
                  onChange={(e) => {
                    setRepoDisplayName(e.target.value);
                    setAddValidation(null);
                  }}
                />
                <p className={pageStyles.hint}>
                  支持普通名称或安全的 owner/repo 格式，不能包含反斜杠、盘符或多级路径。
                </p>
              </div>
              <div className={pageStyles.inlineInputRow}>
                <select
                  aria-label="仓库引用类型"
                  className={pageStyles.select}
                  style={{ maxWidth: 110 }}
                  value={repoRefKind}
                  disabled={submittingAdd}
                  onChange={(e) => setRepoRefKind(e.target.value as GitRefKind)}
                >
                  <option value="branch">分支</option>
                  <option value="tag">标签</option>
                  <option value="commit">提交</option>
                </select>
                <input
                  type="text"
                  aria-label="分支、标签或提交号"
                  className={pageStyles.input}
                  placeholder="留空则使用默认分支"
                  value={repoRefName}
                  disabled={submittingAdd}
                  onChange={(e) => setRepoRefName(e.target.value)}
                />
              </div>
            </React.Fragment>
          )}

          {addValidation ? (
            <div className={pageStyles.noticeWarning} role="alert">
              {addValidation}
            </div>
          ) : null}
          {addError ? <ErrorAlert error={addError} /> : null}

          <div className={pageStyles.rowActions} style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className={pageStyles.btnSecondary}
              disabled={submittingAdd}
              onClick={() => setAddModalOpen(false)}
            >
              取消
            </button>
            <button
              type="submit"
              className={pageStyles.btnPrimary}
              disabled={submittingAdd || !targetKbId}
              data-testid="notebook-add-source-submit-btn"
            >
              {submittingAdd ? '正在添加…' : '确认添加'}
            </button>
          </div>
        </form>
      </Modal>
    </aside>
  );
}
