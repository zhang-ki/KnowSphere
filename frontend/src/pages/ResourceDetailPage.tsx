import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type {
  GetResourceOutlineParams,
  ListResourceRevisionsParams,
  TraceResourceCallGraphParams,
  UploadTransferProgress,
} from '../api/platformApi';
import type {
  KnowledgeBase,
  Resource,
  ResourceContextReadRequest,
  ResourceContextReadResponse,
  ResourceGrepRequest,
  ResourceOutlineResponse,
  ResourcePatchStatus,
  ResourceVersionDiffRequest,
  ResourceVersionListResponse,
  SourceRevisionItem,
  Space,
} from '../api/types';
import { IconMoreHorizontal } from '../components/Icons';
import { Modal } from '../components/Modal';
import { Pagination } from '../components/Pagination';
import { ResourceExplorerPanel } from '../components/ResourceExplorerPanel';
import { AgentSyncBadge, ResourceTypeBadge, StatusBadge } from '../components/RoleBadge';
import { SourceEvolutionPanel } from '../components/SourceEvolutionPanel';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import { formatReadableFilePath, isInternalStagingPath } from '../utils/citations';
import { formatBytes, formatFriendlyTime, shortSha } from '../utils/format';
import { validateResourceDisplayName } from '../utils/resourceName';
import {
  compatibleUploadExtensionsFor,
  formatFamilyLabel,
  MAX_UPLOAD_SIZE_BYTES,
  resolveUploadFormatFamily,
} from '../utils/uploadConstants';
import styles from './Pages.module.css';

type ResourceDetailTab = 'content' | 'versions' | 'diff' | 'explore';

interface ResourceHeadState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  kb: KnowledgeBase | null;
  resource: Resource | null;
  error: PlatformApiError | null;
}

interface VersionsQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: ResourceVersionListResponse | null;
  error: PlatformApiError | null;
}

function parsePositiveInt(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function safeExternalHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function normalizeTab(raw: string | null): ResourceDetailTab {
  if (raw === 'versions' || raw === 'diff' || raw === 'explore' || raw === 'content') {
    return raw;
  }
  return 'content';
}

function friendlyFormatMismatchMessage(
  err: PlatformApiError,
  currentFamilyText: string | null
): string | null {
  const msg = `${err.code} ${err.message}`;
  if (
    err.status === 422 &&
    (String(err.code) === 'CROSS_FORMAT_VERSION_APPEND_FORBIDDEN' ||
      /CROSS_FORMAT|跨格式|格式族|format/i.test(msg))
  ) {
    return currentFamilyText
      ? `格式不兼容：当前资料属于「${currentFamilyText}」，无法把不同格式的文件追加为新版本，否则无法保留连续版本历史。请改为上传同格式文件，或在知识库中将其作为新资料单独上传。`
      : '格式不兼容：新版本与当前资料的格式类型不一致。请上传同格式文件，或在知识库中将其作为新资料单独上传。';
  }
  return null;
}

export function ResourceDetailPage(): React.ReactElement {
  const {
    spaceId = '',
    knowledgeBaseId = '',
    resourceId = '',
  } = useParams<{
    spaceId: string;
    knowledgeBaseId: string;
    resourceId: string;
  }>();
  const { api, persona, selectSpace } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = normalizeTab(searchParams.get('tab'));
  const highlightedRevisionId = searchParams.get('revisionId')?.trim() || null;
  const highlightedVersionId = searchParams.get('versionId')?.trim() || null;
  const isCitationHistorical = searchParams.get('historical') === '1';
  const citationPath = searchParams.get('path')?.trim() || null;
  const citationPage = parsePositiveInt(searchParams.get('page'));
  const originalPage = parsePositiveInt(searchParams.get('citedPage')) ?? citationPage;
  const openPdfPage = (page: number, path?: string | null) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'content');
    if (originalPage && !next.has('citedPage') && citationEvidenceId) {
      next.set('citedPage', String(originalPage));
    }
    next.set('page', String(page));
    if (path) next.set('path', path);
    // A range on a different page must never fall back to the old evidence.
    for (const key of ['lineStart', 'lineEnd', 'evidenceId']) next.delete(key);
    setSearchParams(next, { replace: true });
  };
  const citationLineStart = parsePositiveInt(searchParams.get('lineStart'));
  const citationLineEnd = parsePositiveInt(searchParams.get('lineEnd')) ?? citationLineStart;
  const citationEvidenceId = searchParams.get('evidenceId')?.trim() || null;
  const hasCitationTarget = Boolean(
    citationPage !== null ||
      citationLineStart !== null ||
      citationEvidenceId ||
      citationPath ||
      highlightedRevisionId
  );

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [headRefreshTick, setHeadRefreshTick] = useState(0);
  const [versionsReloadTick, setVersionsReloadTick] = useState(0);
  const [evolutionRefreshTick, setEvolutionRefreshTick] = useState(0);
  const [refreshingRepo, setRefreshingRepo] = useState(false);
  const [loadedRevisions, setLoadedRevisions] = useState<SourceRevisionItem[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Modals
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [manageModalOpen, setManageModalOpen] = useState(false);

  // Edit displayName / status / softDelete state
  const [editDisplayName, setEditDisplayName] = useState('');
  const [renameValidationError, setRenameValidationError] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);

  // Append new version upload state (for FILE resources)
  const [appendFile, setAppendFile] = useState<File | null>(null);
  const [appendSourceRevision, setAppendSourceRevision] = useState('');
  const [appendIdempotencyKey, setAppendIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadTransferProgress | null>(null);
  const [uploadModalError, setUploadModalError] = useState<PlatformApiError | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Content tab state (citation auto-jump + outline preview)
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<PlatformApiError | null>(null);
  const [contentContext, setContentContext] = useState<ResourceContextReadResponse | null>(null);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [outlineData, setOutlineData] = useState<ResourceOutlineResponse | null>(null);
  const [activePassageLabel, setActivePassageLabel] = useState<string | null>(null);
  const [pdfPageInput, setPdfPageInput] = useState<string>(() =>
    citationPage !== null ? String(citationPage) : '1'
  );
  const [pdfPageValidationError, setPdfPageValidationError] = useState<string | null>(null);

  const [actionError, setActionError] = useState<{ key: string; error: PlatformApiError } | null>(
    null
  );
  const [actionNotice, setActionNotice] = useState<{ key: string; text: string } | null>(null);

  const headKey = `${persona}:${spaceId}:${knowledgeBaseId}:${resourceId}:${headReloadTick}`;
  const versionsBaseKey = `${persona}:${spaceId}:${knowledgeBaseId}:${resourceId}:${page}:${pageSize}`;
  const versionsKey = `${versionsBaseKey}:${versionsReloadTick}`;

  const [headState, setHeadState] = useState<ResourceHeadState>({
    key: headKey,
    status: 'loading',
    space: null,
    kb: null,
    resource: null,
    error: null,
  });

  const [versionsState, setVersionsState] = useState<VersionsQueryState>({
    key: versionsKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const headSeqRef = useRef(0);
  const versionsSeqRef = useRef(0);
  const currentHeadKeyRef = useRef(headKey);
  currentHeadKeyRef.current = headKey;
  const currentVersionsKeyRef = useRef(versionsKey);
  currentVersionsKeyRef.current = versionsKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  const setActiveTab = useCallback(
    (tab: ResourceDetailTab) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', tab);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  useEffect(() => {
    setPage(1);
    setAppendFile(null);
    setAppendSourceRevision('');
    setUploadProgress(null);
    setUploadModalError(null);
    setUploadModalOpen(false);
    setManageModalOpen(false);
    setLoadedRevisions([]);
    setContentContext(null);
    setContentError(null);
    setOutlineData(null);
    setActivePassageLabel(null);
    setPdfPageValidationError(null);
  }, [spaceId, knowledgeBaseId, resourceId, persona]);

  useEffect(() => {
    if (citationPage !== null) {
      setPdfPageInput(String(citationPage));
    }
    setPdfPageValidationError(null);
  }, [citationPage]);

  useEffect(() => {
    const controller = new AbortController();
    headSeqRef.current += 1;
    const mySeq = headSeqRef.current;
    const keySnapshot = headKey;

    setHeadState((prev) =>
      prev.key === keySnapshot && prev.status === 'ready'
        ? prev
        : {
            key: keySnapshot,
            status: 'loading',
            space: null,
            kb: null,
            resource: null,
            error: null,
          }
    );

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      api.getKnowledgeBase(knowledgeBaseId, controller.signal),
      api.getResource(resourceId, controller.signal),
    ])
      .then(([space, kb, resource]) => {
        if (
          controller.signal.aborted ||
          mySeq !== headSeqRef.current ||
          currentHeadKeyRef.current !== keySnapshot
        ) {
          return;
        }
        if (
          kb.spaceId !== space.id ||
          resource.spaceId !== space.id ||
          resource.knowledgeBaseId !== kb.id
        ) {
          setHeadState({
            key: keySnapshot,
            status: 'error',
            space: null,
            kb: null,
            resource: null,
            error: new PlatformApiError(404, {
              code: 'NOT_FOUND',
              message: '请求的资料不属于当前空间或知识库',
              requestId: 'client-resource-context-mismatch',
              details: [],
            }),
          });
          return;
        }
        setHeadState({
          key: keySnapshot,
          status: 'ready',
          space,
          kb,
          resource,
          error: null,
        });
        setEditDisplayName(resource.displayName);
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
          kb: null,
          resource: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, knowledgeBaseId, resourceId, headKey, headRefreshTick]);

  useEffect(() => {
    const controller = new AbortController();
    versionsSeqRef.current += 1;
    const mySeq = versionsSeqRef.current;
    const keySnapshot = versionsKey;

    setVersionsState((prev) =>
      prev.key.startsWith(`${versionsBaseKey}:`) && prev.status === 'ready'
        ? prev
        : {
            key: keySnapshot,
            status: 'loading',
            data: null,
            error: null,
          }
    );

    api
      .listResourceVersions(resourceId, { page, pageSize }, controller.signal)
      .then((res) => {
        if (
          controller.signal.aborted ||
          mySeq !== versionsSeqRef.current ||
          currentVersionsKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setVersionsState({
          key: keySnapshot,
          status: 'ready',
          data: res,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== versionsSeqRef.current) {
          return;
        }
        setVersionsState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, resourceId, page, pageSize, versionsBaseKey, versionsKey]);

  const effectiveHead: ResourceHeadState =
    headState.key === headKey
      ? headState
      : { key: headKey, status: 'loading', space: null, kb: null, resource: null, error: null };

  const effectiveVersions: VersionsQueryState =
    versionsState.key.startsWith(`${versionsBaseKey}:`)
      ? versionsState
      : { key: versionsKey, status: 'loading', data: null, error: null };

  const readyResource = effectiveHead.status === 'ready' ? effectiveHead.resource : null;

  const isTrackingPendingSync =
    readyResource != null &&
    readyResource.agentSyncStatus === 'SYNC_PENDING' &&
    readyResource.status !== 'DELETED';

  useEffect(() => {
    if (!isTrackingPendingSync) {
      return;
    }
    const keySnapshot = headKey;
    const controller = new AbortController();
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const maxAttempts = 60;
    const pollIntervalMs = 2000;

    const scheduleNext = () => {
      if (controller.signal.aborted || attempts >= maxAttempts) {
        return;
      }
      timerId = setTimeout(() => {
        attempts += 1;
        api
          .getResource(resourceId, controller.signal)
          .then((polled) => {
            if (controller.signal.aborted || currentHeadKeyRef.current !== keySnapshot) {
              return;
            }
            setHeadState((prev) =>
              prev.key === keySnapshot && prev.status === 'ready'
                ? { ...prev, resource: polled }
                : prev
            );
            if (polled.agentSyncStatus === 'SYNC_PENDING') {
              scheduleNext();
              return;
            }
            if (polled.agentSyncStatus === 'SYNCED') {
              const sha = polled.sourceMetadata?.latestCommitSha;
              setActionNotice({
                key: keySnapshot,
                text: `索引已建立，现在可以针对此资料提问${sha ? `（当前提交 @${shortSha(sha, 7)}）` : ''}。`,
              });
              setEvolutionRefreshTick((t) => t + 1);
              setVersionsReloadTick((t) => t + 1);
            } else if (polled.agentSyncStatus === 'SYNC_FAILED') {
              const hasPrev = Boolean(
                polled.sourceMetadata?.lastSyncedAt && polled.sourceMetadata?.kwSourceId
              );
              setActionNotice({
                key: keySnapshot,
                text: hasPrev
                  ? `更新失败，上一版仍可提问：${polled.lastSyncError ?? '请检查网页内容或稍后重试。'}`
                  : `建立索引失败：${polled.lastSyncError ?? '请检查资料内容或稍后重试。'}`,
              });
            }
          })
          .catch((err) => {
            if (isAbortError(err) || controller.signal.aborted) {
              return;
            }
            scheduleNext();
          });
      }, pollIntervalMs);
    };

    scheduleNext();

    return () => {
      controller.abort();
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, [api, resourceId, headKey, isTrackingPendingSync]);

  // Content Tab: auto-load cited passage (page / line range / evidence) or outline
  const isReadableInKw =
    readyResource != null &&
    readyResource.status !== 'DELETED' &&
    (readyResource.agentSyncStatus === 'SYNCED' || Boolean(readyResource.sourceMetadata?.kwSourceId));

  // Ensure revisions dropdown is populated when entering Explore tab directly
  useEffect(() => {
    if (activeTab !== 'explore' || !isReadableInKw || loadedRevisions.length > 0) {
      return;
    }
    const controller = new AbortController();
    api
      .listResourceRevisions(resourceId, { limit: 30 }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res.revisions) {
          setLoadedRevisions(res.revisions);
        }
      })
      .catch(() => {
        // Non-blocking best-effort
      });
    return () => controller.abort();
  }, [activeTab, isReadableInKw, loadedRevisions.length, api, resourceId]);

  useEffect(() => {
    if (activeTab !== 'content' || !isReadableInKw || !readyResource) {
      return;
    }
    const controller = new AbortController();

    const loadCitationOrOutline = async () => {
      if (hasCitationTarget) {
        setContentContext(null);
        setActivePassageLabel(null);
        setContentLoading(true);
        setContentError(null);
        try {
          let loaded: ResourceContextReadResponse | null = null;
          const webEvidence = readyResource.type === 'WEB_PAGE' && Boolean(citationEvidenceId);
          // HTML citations identify extracted blocks even when snapshot line offsets differ.
          if (!webEvidence && (citationPage !== null || citationLineStart !== null)) {
            try {
              const rangeRes = await api.readResourceContext(
                resourceId,
                {
                  mode: 'range',
                  path: citationPath || null,
                  revisionId: highlightedRevisionId,
                  pageStart: citationPage,
                  pageEnd: citationPage,
                  lineStart: citationLineStart,
                  lineEnd: citationLineEnd,
                  maxChars: 8000,
                },
                controller.signal
              );
              if (rangeRes.passages.length > 0 || !citationEvidenceId) {
                loaded = rangeRes;
              }
            } catch (rangeErr) {
              if (isAbortError(rangeErr) || controller.signal.aborted) return;
              if (!citationEvidenceId) {
                throw rangeErr;
              }
            }
          }
          if (!loaded && citationEvidenceId) {
            loaded = await api.readResourceContext(
              resourceId,
              {
                mode: webEvidence ? 'parent' : 'surrounding',
                evidenceId: citationEvidenceId,
                revisionId: highlightedRevisionId,
                window: 1,
                maxChars: 6000,
              },
              controller.signal
            );
          }
          if (!controller.signal.aborted) {
            setContentContext(loaded);
            if (citationPage !== null) {
              setActivePassageLabel(`第 ${citationPage} 页`);
            } else if (citationLineStart !== null) {
              setActivePassageLabel(
                citationLineEnd && citationLineEnd !== citationLineStart
                  ? `第 ${citationLineStart}–${citationLineEnd} 行`
                  : `第 ${citationLineStart} 行`
              );
            } else if (citationPath) {
              setActivePassageLabel(
                formatReadableFilePath(citationPath, readyResource?.displayName ?? '引用原文位置')
              );
            } else {
              setActivePassageLabel('引用原文位置');
            }
          }
        } catch (err) {
          if (!isAbortError(err) && !controller.signal.aborted) {
            setContentError(toPlatformApiError(err));
          }
        } finally {
          if (!controller.signal.aborted) {
            setContentLoading(false);
          }
        }
      }

      // Also load outline softly so users can browse sections
      setOutlineLoading(true);
      try {
        const outline = await api.getResourceOutline(
          resourceId,
          {
            revisionId: highlightedRevisionId ?? undefined,
            maxDepth: 3,
            limit: 60,
          },
          controller.signal
        );
        if (!controller.signal.aborted) {
          setOutlineData(outline);
        }
      } catch {
        // Outline preview is best-effort on the content tab
      } finally {
        if (!controller.signal.aborted) {
          setOutlineLoading(false);
        }
      }
    };

    void loadCitationOrOutline();
    return () => controller.abort();
  }, [
    activeTab,
    isReadableInKw,
    readyResource?.id,
    readyResource?.agentSyncStatus,
    evolutionRefreshTick,
    api,
    resourceId,
    hasCitationTarget,
    citationPath,
    citationPage,
    citationLineStart,
    citationLineEnd,
    citationEvidenceId,
    highlightedRevisionId,
  ]);

  const handleReadPassage = useCallback(
    async (req: ResourceContextReadRequest, label: string) => {
      setContentLoading(true);
      setContentError(null);
      setActivePassageLabel(label);
      try {
        const res = await api.readResourceContext(resourceId, req);
        setContentContext(res);
      } catch (err) {
        if (!isAbortError(err)) {
          setContentError(toPlatformApiError(err));
        }
      } finally {
        setContentLoading(false);
      }
    },
    [api, resourceId]
  );

  const scopedError = actionError && actionError.key === headKey ? actionError.error : null;
  const scopedNotice = actionNotice && actionNotice.key === headKey ? actionNotice.text : null;

  const handleRenameResource = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (mutating) {
        return;
      }
      const nameErr = validateResourceDisplayName(editDisplayName, { required: true });
      if (nameErr) {
        setRenameValidationError(nameErr);
        return;
      }
      setRenameValidationError(null);
      const keySnapshot = headKey;
      setMutating(true);
      setActionError(null);
      setActionNotice(null);

      try {
        const updated = await api.updateResource(resourceId, {
          displayName: editDisplayName.trim(),
        });
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已将资料重命名为「${updated.displayName}」。`,
        });
        setManageModalOpen(false);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutating(false);
        }
      }
    },
    [api, resourceId, headKey, editDisplayName, mutating]
  );

  const handlePatchStatus = useCallback(
    async (targetStatus: ResourcePatchStatus) => {
      if (mutating) {
        return;
      }
      const keySnapshot = headKey;
      setMutating(true);
      setActionError(null);
      setActionNotice(null);

      try {
        const updated = await api.updateResource(resourceId, { status: targetStatus });
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text:
            updated.status === 'ARCHIVED'
              ? `已归档资料「${updated.displayName}」，随时可以恢复。`
              : `已恢复资料「${updated.displayName}」。`,
        });
        setManageModalOpen(false);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutating(false);
        }
      }
    },
    [api, resourceId, headKey, mutating]
  );

  const handleSoftDelete = useCallback(async () => {
    if (mutating) {
      return;
    }
    const keySnapshot = headKey;
    setMutating(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const deleted = await api.deleteResource(resourceId);
      if (currentHeadKeyRef.current !== keySnapshot) {
        return;
      }
      setActionNotice({
        key: keySnapshot,
        text: `已删除资料「${deleted.displayName}」，关联索引将在后台清理。`,
      });
      setManageModalOpen(false);
      setHeadRefreshTick((t) => t + 1);
      setVersionsReloadTick((t) => t + 1);
    } catch (err) {
      if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
        setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
      }
    } finally {
      if (currentHeadKeyRef.current === keySnapshot) {
        setMutating(false);
      }
    }
  }, [api, resourceId, headKey, mutating]);

  const handleAppendFileVersion = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (uploadingVersion || !appendFile) {
        return;
      }
      const keySnapshot = headKey;
      setUploadingVersion(true);
      setUploadProgress(null);
      setUploadModalError(null);
      setActionError(null);
      setActionNotice(null);

      try {
        const updated = await api.uploadFileResource(knowledgeBaseId, {
          file: appendFile,
          resourceId,
          sourceRevision: appendSourceRevision.trim() || null,
          idempotencyKey: appendIdempotencyKey.trim() || undefined,
          onUploadProgress: (progress) => {
            if (currentHeadKeyRef.current === keySnapshot) {
              setUploadProgress(progress);
            }
          },
        });
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已上传新版本 v${updated.latestVersion?.versionNo ?? ''}（${updated.latestVersion?.fileName ?? ''}），正在建立索引...`,
        });
        setAppendFile(null);
        setUploadProgress(null);
        setAppendSourceRevision('');
        setAppendIdempotencyKey(generateIdempotencyKey());
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        setUploadModalOpen(false);
        setHeadRefreshTick((t) => t + 1);
        setVersionsReloadTick((t) => t + 1);
        setEvolutionRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          const apiErr = toPlatformApiError(err);
          setUploadModalError(apiErr);
          setUploadProgress(null);
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setUploadingVersion(false);
        }
      }
    },
    [
      api,
      knowledgeBaseId,
      resourceId,
      headKey,
      appendFile,
      appendSourceRevision,
      appendIdempotencyKey,
      uploadingVersion,
    ]
  );

  const handleReimportWebPage = useCallback(async () => {
    if (mutating) return;
    const key = headKey;
    const convertingBookmark =
      effectiveHead.resource?.type === 'WEB_PAGE' &&
      effectiveHead.resource.sourceMetadata?.registrationMode !== 'KW_SYNCED';
    setMutating(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const updated = await api.importWebPage(knowledgeBaseId, { resourceId }, generateIdempotencyKey());
      if (currentHeadKeyRef.current !== key) return;
      setActionNotice({
        key,
        text: convertingBookmark
          ? updated.agentSyncStatus === 'SYNCED'
            ? '已导入网页正文，现在可以针对此资料提问。'
            : '已导入网页正文，正在建立索引，完成后即可提问。'
          : updated.agentSyncStatus === 'SYNCED'
            ? '网页正文未变化，已保留当前版本。'
            : '已保存网页正文，正在重新建立索引。',
      });
      setHeadRefreshTick((tick) => tick + 1);
      setVersionsReloadTick((tick) => tick + 1);
    } catch (err) {
      if (!isAbortError(err) && currentHeadKeyRef.current === key) {
        setActionError({ key, error: toPlatformApiError(err) });
        setHeadRefreshTick((tick) => tick + 1);
      }
    } finally {
      if (currentHeadKeyRef.current === key) setMutating(false);
    }
  }, [api, effectiveHead.resource, headKey, knowledgeBaseId, mutating, resourceId]);

  const handleRefreshGitRepo = useCallback(async () => {
    if (refreshingRepo || mutating) {
      return;
    }
    const keySnapshot = headKey;
    setRefreshingRepo(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const retryFailed = effectiveHead.resource?.agentSyncStatus === 'SYNC_FAILED';
      const refreshed = await api.refreshResource(
        resourceId,
        retryFailed ? { retryFailed: true } : undefined
      );
      if (currentHeadKeyRef.current !== keySnapshot) {
        return;
      }
      const nextStage =
        refreshed.syncStatus === 'SYNC_PENDING'
          ? refreshed.jobState === 'running'
            ? 'INDEXING'
            : 'QUEUED'
          : null;
      setActionNotice({
        key: keySnapshot,
        text:
          refreshed.syncStatus === 'SYNC_PENDING'
            ? nextStage === 'QUEUED'
              ? `已加入同步队列${refreshed.commitSha ? `（@${shortSha(refreshed.commitSha, 7)}）` : ''}，正在等待前序任务完成后自动开始索引...`
              : `已开始同步最新提交${refreshed.commitSha ? `（@${shortSha(refreshed.commitSha, 7)}）` : ''}，正在索引...`
            : refreshed.changed
              ? `仓库已同步到最新提交${refreshed.commitSha ? `（@${shortSha(refreshed.commitSha, 7)}）` : ''}。`
              : '仓库已是最新版本，无需重新索引。',
      });
      setHeadState((prev) =>
        prev.key === keySnapshot && prev.status === 'ready' && prev.resource
          ? {
              ...prev,
              resource: {
                ...prev.resource,
                agentSyncStatus: refreshed.syncStatus,
                syncStage: nextStage,
              },
            }
          : prev
      );
      setHeadRefreshTick((t) => t + 1);
      setEvolutionRefreshTick((t) => t + 1);
    } catch (err) {
      if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
        setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
      }
    } finally {
      if (currentHeadKeyRef.current === keySnapshot) {
        setRefreshingRepo(false);
      }
    }
  }, [api, resourceId, headKey, refreshingRepo, mutating]);

  const handleSyncFileResource = useCallback(async () => {
    if (refreshingRepo || mutating) {
      return;
    }
    const keySnapshot = headKey;
    setRefreshingRepo(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const refreshed = await api.refreshResource(resourceId);
      if (currentHeadKeyRef.current !== keySnapshot) {
        return;
      }
      setActionNotice({
        key: keySnapshot,
        text:
          refreshed.syncStatus === 'SYNCED'
            ? '文件已完成索引同步，现在可以直接提问。'
            : '已对原文件发起补同步，正在建立索引（页面将自动更新状态）...',
      });
      setHeadState((prev) =>
        prev.key === keySnapshot && prev.status === 'ready' && prev.resource
          ? {
              ...prev,
              resource: {
                ...prev.resource,
                agentSyncStatus: refreshed.syncStatus,
                syncStage: refreshed.syncStatus === 'SYNC_PENDING' ? 'QUEUED' : null,
                lastSyncError: null,
              },
            }
          : prev
      );
      setHeadRefreshTick((t) => t + 1);
      setEvolutionRefreshTick((t) => t + 1);
    } catch (err) {
      if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
        setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
      }
    } finally {
      if (currentHeadKeyRef.current === keySnapshot) {
        setRefreshingRepo(false);
      }
    }
  }, [api, resourceId, headKey, refreshingRepo, mutating]);

  const loadRevisionsForPanel = useCallback(
    (params: ListResourceRevisionsParams, signal: AbortSignal) =>
      api.listResourceRevisions(resourceId, params, signal),
    [api, resourceId]
  );

  const runDiffForPanel = useCallback(
    (input: ResourceVersionDiffRequest, signal: AbortSignal) =>
      api.diffResourceVersions(resourceId, input, signal),
    [api, resourceId]
  );

  const getOutlineForPanel = useCallback(
    (params: GetResourceOutlineParams, signal: AbortSignal) =>
      api.getResourceOutline(resourceId, params, signal),
    [api, resourceId]
  );

  const readContextForPanel = useCallback(
    (body: ResourceContextReadRequest, signal: AbortSignal) =>
      api.readResourceContext(resourceId, body, signal),
    [api, resourceId]
  );

  const grepTextForPanel = useCallback(
    (body: ResourceGrepRequest, signal: AbortSignal) =>
      api.grepResourceText(resourceId, body, signal),
    [api, resourceId]
  );

  const traceCallGraphForPanel = useCallback(
    (params: TraceResourceCallGraphParams, signal: AbortSignal) =>
      api.traceResourceCallGraph(resourceId, params, signal),
    [api, resourceId]
  );

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载资料详情..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert
          error={effectiveHead.error}
          onRetry={() => setHeadReloadTick((t) => t + 1)}
        />
        <div className={styles.itemActions}>
          <Link
            to={`/spaces/${spaceId}/knowledge-bases/${knowledgeBaseId}`}
            className={styles.btnSecondary}
          >
            返回知识库
          </Link>
          <Link to={`/spaces/${spaceId}`} className={styles.btnSecondary}>
            返回空间
          </Link>
        </div>
      </div>
    );
  }

  const space = effectiveHead.space;
  const kb = effectiveHead.kb;
  const resource = effectiveHead.resource;
  if (!space || !kb || !resource) {
    return <EmptyState title="未找到资料" description="目标资料不存在或无权查看。" />;
  }

  const canWrite = space.status === 'ACTIVE' && canWriteSpaceContent(space.role);
  const isDeleted = resource.status === 'DELETED';
  const isArchived = resource.status === 'ARCHIVED';
  const isKbArchived = kb.status === 'ARCHIVED';
  const canAppendVersion =
    canWrite && resource.type === 'FILE' && !isDeleted && !isArchived && !isKbArchived;
  const canRefreshGit =
    canWrite && resource.type === 'GIT_REPOSITORY' && !isDeleted && !isArchived && !isKbArchived;

  const compatibleExts = compatibleUploadExtensionsFor(
    resource.latestVersion?.fileName,
    resource.latestVersion?.mediaType
  );
  const currentFamily = resolveUploadFormatFamily(
    resource.latestVersion?.fileName,
    resource.latestVersion?.mediaType
  );
  const currentFamilyText = formatFamilyLabel(currentFamily);
  const pickedFileFamily = appendFile ? resolveUploadFormatFamily(appendFile.name, appendFile.type) : null;
  const hasFormatMismatchWarning = Boolean(
    appendFile && currentFamily && pickedFileFamily && pickedFileFamily !== currentFamily
  );
  const isPdfFile = currentFamily === 'pdf';
  const pdfOutlineDoc =
    outlineData?.documents?.find((d) => d.pageCount && d.pageCount > 0) ??
    outlineData?.documents?.[0] ??
    null;
  const pdfTotalPages = pdfOutlineDoc?.pageCount ?? null;
  const isCitationPageOutOfRange = Boolean(
    isPdfFile && citationPage !== null && pdfTotalPages !== null && citationPage > pdfTotalPages
  );
  const isImportedWeb = resource.type === 'WEB_PAGE' && resource.sourceMetadata?.registrationMode === 'KW_SYNCED';
  const isBookmark = resource.type === 'WEB_PAGE' && !isImportedWeb;
  const hasPreviousSyncedVersion = Boolean(
    resource.sourceMetadata?.lastSyncedAt && resource.sourceMetadata?.kwSourceId
  );
  const canAskResource =
    canWrite &&
    !isKbArchived &&
    !isDeleted &&
    !isArchived &&
    (resource.agentSyncStatus === 'SYNCED' ||
      (hasPreviousSyncedVersion &&
        (resource.agentSyncStatus === 'SYNC_PENDING' ||
          resource.agentSyncStatus === 'SYNC_PENDING_CONTRACT' ||
          resource.agentSyncStatus === 'SYNC_FAILED')));
  const canConvertBookmark =
    isBookmark && canWrite && !isDeleted && !isArchived && !isKbArchived;

  const currentVersionLabel = resource.latestVersion
    ? `v${resource.latestVersion.versionNo}`
    : resource.sourceMetadata?.latestCommitSha
      ? `@${shortSha(resource.sourceMetadata.latestCommitSha, 7)}`
      : null;

  const friendlyModalErrText = uploadModalError
    ? friendlyFormatMismatchMessage(uploadModalError, currentFamilyText)
    : null;

  const tabs: readonly { id: ResourceDetailTab; label: string; hidden?: boolean }[] = [
    { id: 'content', label: '内容' },
    { id: 'versions', label: '版本' },
    { id: 'diff', label: '对比', hidden: isBookmark },
    { id: 'explore', label: '探索', hidden: isBookmark },
  ];

  return (
    <div
      className={styles.page}
      data-testid={`resource-detail-${resource.id}`}
      data-space-id={space.id}
    >
      {/* Clean Header: Filename, Sync Status, Current Version, Primary Actions */}
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{resource.displayName}</h1>
            {!isDeleted ? (
              <AgentSyncBadge
                status={resource.agentSyncStatus}
                syncStage={resource.syncStage}
                uploading={uploadingVersion}
                hasPreviousSyncedVersion={hasPreviousSyncedVersion}
              />
            ) : null}
            {currentVersionLabel ? (
              <span className={styles.versionPill} data-testid="resource-current-version">
                {currentVersionLabel}
              </span>
            ) : null}
            {isArchived || isDeleted ? <StatusBadge status={resource.status} /> : null}
          </div>
          <p className={styles.pageSubtitle}>
            <Link to={`/spaces/${space.id}/knowledge-bases/${kb.id}`}>{kb.name}</Link>
            {' · '}
            <ResourceTypeBadge type={resource.type} indexedWebPage={isImportedWeb} />
            {resource.latestVersion?.sizeBytes ? (
              <> · {formatBytes(resource.latestVersion.sizeBytes)}</>
            ) : null}
            {' · 更新于 '}
            <span title={resource.updatedAt}>{formatFriendlyTime(resource.updatedAt)}</span>
            {resource.type === 'WEB_PAGE' && safeExternalHttpUrl(resource.sourceMetadata?.url) ? (
              <> · <a href={safeExternalHttpUrl(resource.sourceMetadata?.url)!} target="_blank" rel="noreferrer noopener">打开原网页</a></>
            ) : null}
          </p>
        </div>

        <div className={styles.headerActions}>
          {canConvertBookmark ? (
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={mutating}
              data-testid="convert-bookmark-import-btn"
              onClick={() => void handleReimportWebPage()}
            >
              {mutating ? '正在导入…' : '导入正文'}
            </button>
          ) : null}
          {isImportedWeb && canWrite && !isArchived && !isDeleted && !isKbArchived ? (
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={mutating || isTrackingPendingSync}
              data-testid="resource-reimport-web-btn"
              onClick={() => void handleReimportWebPage()}
            >
              {mutating ? '正在导入…' : '重新导入'}
            </button>
          ) : null}
          {resource.type === 'FILE' &&
          resource.agentSyncStatus === 'SYNC_PENDING_CONTRACT' &&
          canAppendVersion ? (
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={refreshingRepo || mutating}
              data-testid="resource-header-sync-file-btn"
              onClick={() => void handleSyncFileResource()}
            >
              {refreshingRepo ? '正在同步...' : '立即同步'}
            </button>
          ) : null}
          {resource.type === 'FILE' && canAppendVersion ? (
            <button
              type="button"
              className={
                resource.agentSyncStatus === 'SYNC_PENDING_CONTRACT'
                  ? styles.btnSecondary
                  : styles.btnPrimary
              }
              data-testid="open-upload-version-modal-btn"
              onClick={() => {
                setUploadModalError(null);
                setAppendFile(null);
                setUploadModalOpen(true);
              }}
            >
              上传新版本
            </button>
          ) : null}
          {resource.type === 'GIT_REPOSITORY' ? (
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={!canRefreshGit || refreshingRepo || mutating}
              data-testid="resource-refresh-git-btn"
              onClick={() => void handleRefreshGitRepo()}
            >
              {refreshingRepo ? '正在刷新...' : '刷新仓库'}
            </button>
          ) : null}
          {canAskResource ? (
            <Link
              to={`/spaces/${space.id}/sessions?kbId=${encodeURIComponent(kb.id)}`}
              className={styles.btnGhost}
              data-testid="resource-ask-link"
            >
              去提问
            </Link>
          ) : null}
          {canWrite && !isDeleted ? (
            <button
              type="button"
              className={styles.btnGhost}
              aria-label="管理资料"
              title="管理资料（重命名、归档、删除）"
              data-testid="open-manage-resource-modal-btn"
              onClick={() => setManageModalOpen(true)}
            >
              <IconMoreHorizontal size={16} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Status & Recovery Banners */}
      {!canWrite ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="resource-detail-readonly-notice"
        >
          {space.status === 'ARCHIVED'
            ? '当前空间已归档，仅可查看资料内容与版本历史。'
            : '你是当前空间的只读成员，仅可查看资料内容与版本历史。'}
        </div>
      ) : null}

      {isDeleted ? (
        <div className={styles.noticeWarning} role="status" data-testid="resource-deleted-banner">
          此资料已于 {formatFriendlyTime(resource.deletedAt)} 删除，不可再编辑或上传新版本。
        </div>
      ) : null}

      {isTrackingPendingSync ? (
        <div
          className={styles.liveProgressBox}
          role="status"
          aria-live="polite"
          data-testid="resource-sync-polling-banner"
        >
          <span>
            {resource.syncStage === 'QUEUED'
              ? hasPreviousSyncedVersion
                ? '正在排队等待更新，前序任务完成后将自动开始索引，期间仍可使用上一版提问（页面将自动刷新状态）...'
                : '正在排队等待处理，前序同步任务完成后将自动开始索引（页面将自动刷新状态）...'
              : hasPreviousSyncedVersion
                ? '正在更新索引，更新完成前仍可使用上一版提问（页面将自动刷新状态）...'
                : '正在索引，完成后即可在会话中直接提问（页面将自动刷新状态）...'}
          </span>
        </div>
      ) : null}

      {resource.type === 'FILE' &&
      resource.agentSyncStatus === 'SYNC_PENDING_CONTRACT' &&
      !isDeleted &&
      !isArchived ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="resource-legacy-sync-banner"
        >
          <div className={styles.pageHeader}>
            <div>
              <strong>历史文件待同步，当前暂不可用于提问</strong>
              <p className={styles.hint} style={{ marginTop: 4, color: 'inherit' }}>
                此文件上传于旧版模式，尚未同步至知识引擎。点击「立即同步」可直接对原文件补建索引，无需重新上传。
              </p>
            </div>
            {canAppendVersion ? (
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={refreshingRepo || mutating}
                data-testid="resource-sync-file-btn"
                onClick={() => void handleSyncFileResource()}
              >
                {refreshingRepo ? '正在同步...' : '立即同步'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {resource.agentSyncStatus === 'SYNC_FAILED' && !isDeleted ? (
        <div
          className={styles.syncFailedBox}
          role="alert"
          data-testid="resource-sync-failed-banner"
        >
          <strong>
            {hasPreviousSyncedVersion ? '更新失败，上一版仍可提问' : '索引失败，当前暂不可用于提问'}
          </strong>
          <div>
            失败原因：{resource.lastSyncError || '资料解析或同步时发生异常，请检查文件内容或仓库访问权限后重试。'}
          </div>
          <div className={styles.rowActions}>
            {resource.type === 'FILE' && canAppendVersion ? (
              <>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  disabled={refreshingRepo || mutating}
                  data-testid="resource-sync-failed-retry-file-btn"
                  onClick={() => void handleSyncFileResource()}
                >
                  {refreshingRepo ? '正在重试...' : '重试同步原文件'}
                </button>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setUploadModalError(null);
                    setUploadModalOpen(true);
                  }}
                >
                  重新上传新版本
                </button>
              </>
            ) : null}
            {resource.type === 'GIT_REPOSITORY' && canRefreshGit ? (
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={refreshingRepo}
                onClick={() => void handleRefreshGitRepo()}
              >
                {refreshingRepo ? '正在重试...' : '重新同步仓库'}
              </button>
            ) : null}
            {isImportedWeb && canWrite && !isArchived && !isKbArchived ? (
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={mutating || isTrackingPendingSync}
                data-testid="resource-sync-failed-reimport-btn"
                onClick={() => void handleReimportWebPage()}
              >
                {mutating ? '正在导入…' : '重新导入'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {scopedNotice ? (
        <div className={styles.noticeSuccess} role="status" data-testid="resource-detail-notice">
          {scopedNotice}
        </div>
      ) : null}

      {scopedError ? <ErrorAlert error={scopedError} /> : null}

      {/* 4 Purpose-Driven Tabs: 内容 / 版本 / 对比 / 探索 */}
      <nav className={styles.tabBar} role="tablist" aria-label="资料视图切换">
        {tabs
          .filter((t) => !t.hidden)
          .map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              data-testid={`resource-tab-${tab.id}`}
              className={`${styles.tabBtn} ${activeTab === tab.id ? styles.tabBtnActive : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
      </nav>

      {/* TAB 1: 内容 (Direct citation landing + PDF page reader + outline preview) */}
      {activeTab === 'content' ? (
        <section className={styles.listStack} data-testid="resource-panel-content">
          {hasCitationTarget ? (
            <div className={styles.citationTargetBanner} data-testid="citation-target-banner">
              <div>
                <strong>
                  {isDeleted
                    ? '历史引用对应资料已删除（原文不可用）：'
                    : isCitationPageOutOfRange
                      ? '页码超出范围：'
                      : citationPage && !citationEvidenceId
                        ? '阅读位置：'
                        : '已定位到引用位置：'}
                  {isImportedWeb || isInternalStagingPath(citationPath)
                    ? resource.displayName
                    : citationPath ?? resource.latestVersion?.fileName ?? resource.displayName}
                  {citationPage !== null ? ` · 第 ${citationPage} 页` : ''}
                  {isCitationPageOutOfRange && pdfTotalPages ? `（共 ${pdfTotalPages} 页）` : ''}
                  {citationLineStart !== null
                    ? citationLineEnd && citationLineEnd !== citationLineStart
                      ? ` · 第 ${citationLineStart}–${citationLineEnd} 行`
                      : ` · 第 ${citationLineStart} 行`
                    : ''}
                </strong>
                {isCitationHistorical ||
                (highlightedVersionId &&
                  resource.latestVersion &&
                  highlightedVersionId !== resource.latestVersion.id) ? (
                  <span className={styles.versionPill} style={{ marginLeft: 8 }}>
                    历史版本引用
                  </span>
                ) : null}
              </div>
              {!isDeleted ? (
                <div className={styles.rowActions}>
                  {citationPage && originalPage && citationPage !== originalPage ? (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => openPdfPage(originalPage, citationPath || pdfOutlineDoc?.relativePath || null)}
                    >
                      回到引用页（第 {originalPage} 页）
                    </button>
                  ) : null}
                  {highlightedVersionId || highlightedRevisionId ? (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => setActiveTab('versions')}
                    >
                      查看对应版本
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {isBookmark ? (
            <div className={styles.card} data-testid="bookmark-detail-card">
              <h2 className={styles.cardTitle}>网页链接</h2>
              {safeExternalHttpUrl(resource.sourceMetadata?.url) ? (
                <p style={{ margin: 0 }}>
                  <a
                    href={safeExternalHttpUrl(resource.sourceMetadata?.url)!}
                    target="_blank"
                    rel="noreferrer noopener"
                    data-testid="bookmark-original-url"
                  >
                    {resource.sourceMetadata?.url}
                  </a>
                </p>
              ) : null}
              <p className={styles.hint}>
                网页链接当前仅作为参考书签保存，暂不参与正文索引与问答检索。点击「导入正文」可在保留当前名称、链接和所属知识库的前提下转为可提问资料。
              </p>
              {canConvertBookmark ? (
                <div className={styles.rowActions} style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    disabled={mutating}
                    data-testid="bookmark-card-import-btn"
                    onClick={() => void handleReimportWebPage()}
                  >
                    {mutating ? '正在导入…' : '导入正文'}
                  </button>
                </div>
              ) : null}
            </div>
          ) : isDeleted ? (
            <div className={styles.card} data-testid="resource-deleted-content-card">
              <EmptyState
                title="此资料已删除，正文不可用"
                description="为保障删除保护与数据隔离，已删除资料不再提供原文预览、目录或检索，且不可恢复原内容；如需使用请重新上传为新资料。"
              />
            </div>
          ) : !isReadableInKw && loadedRevisions.length === 0 ? (
            <div className={styles.card}>
              <EmptyState
                title={
                  resource.agentSyncStatus === 'SYNC_PENDING'
                    ? resource.syncStage === 'QUEUED'
                      ? '正在排队等待处理'
                      : '正在索引'
                    : resource.agentSyncStatus === 'SYNC_FAILED'
                      ? '索引失败，暂无法预览正文'
                      : '暂未建立内容索引'
                }
                description={
                  resource.agentSyncStatus === 'SYNC_PENDING'
                    ? resource.syncStage === 'QUEUED'
                      ? '同空间有其他入库或刷新任务在执行，排队轮到后将自动开始索引并展示正文。'
                      : '资料索引完成后，这里会自动展示文档目录和正文片段。'
                    : '请按上方提示重新上传、重新导入或同步后再查看内容。'
                }
              />
            </div>
          ) : (
            <>
              {/* Quick PDF Page Reader */}
              {isPdfFile ? (
                <div className={styles.card}>
                  <form
                    className={styles.inlineInputRow}
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      const p = parsePositiveInt(pdfPageInput);
                      if (!p) {
                        setPdfPageValidationError(
                          pdfTotalPages
                            ? `请输入 1–${pdfTotalPages} 之间的有效页码。`
                            : '请输入大于等于 1 的有效页码。'
                        );
                        return;
                      }
                      if (pdfTotalPages !== null && p > pdfTotalPages) {
                        setPdfPageValidationError(
                          `页码超出范围：该文档共 ${pdfTotalPages} 页，请输入 1–${pdfTotalPages} 之间的页码。`
                        );
                        return;
                      }
                      setPdfPageValidationError(null);
                      openPdfPage(p, citationPath || pdfOutlineDoc?.relativePath || null);
                    }}
                  >
                    <label htmlFor="pdf-quick-page-input" className={styles.label}>
                      按页查看 PDF：第
                    </label>
                    <input
                      id="pdf-quick-page-input"
                      type="number"
                      min={1}
                      max={pdfTotalPages ?? undefined}
                      className={styles.input}
                      style={{ maxWidth: 96 }}
                      value={pdfPageInput}
                      onChange={(e) => {
                        setPdfPageInput(e.target.value);
                        setPdfPageValidationError(null);
                      }}
                    />
                    <span className={styles.label}>
                      页{pdfTotalPages ? `（共 ${pdfTotalPages} 页）` : ''}
                    </span>
                    <button
                      type="submit"
                      className={styles.btnSecondary}
                      disabled={contentLoading}
                    >
                      查看该页
                    </button>
                  </form>
                  {pdfPageValidationError ? (
                    <div
                      className={styles.noticeWarning}
                      role="alert"
                      style={{ marginTop: 8 }}
                      data-testid="pdf-page-validation-error"
                    >
                      {pdfPageValidationError}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Cited or Selected Passage Viewer */}
              {contentLoading ? (
                <LoadingSkeleton label="正在加载原文片段..." rows={2} />
              ) : contentError ? (
                <ErrorAlert error={contentError} />
              ) : isCitationPageOutOfRange ? (
                <div className={styles.card} data-testid="pdf-page-out-of-range-alert" role="alert">
                  <EmptyState
                    title={`页码超出范围：第 ${citationPage} 页不存在`}
                    description={`当前 PDF 共有 ${pdfTotalPages} 页，请输入 1–${pdfTotalPages} 之间的页码。`}
                    action={
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={styles.btnPrimary}
                          onClick={() => openPdfPage(1, citationPath || pdfOutlineDoc?.relativePath || null)}
                        >
                          回到第 1 页
                        </button>
                        {pdfTotalPages && pdfTotalPages > 1 ? (
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            onClick={() =>
                              openPdfPage(pdfTotalPages, citationPath || pdfOutlineDoc?.relativePath || null)
                            }
                          >
                            查看最后一页（第 {pdfTotalPages} 页）
                          </button>
                        ) : null}
                      </div>
                    }
                  />
                </div>
              ) : contentContext ? (
                <div className={styles.card} data-testid="citation-target-content">
                  <div className={styles.pageHeader}>
                    <div>
                      <h2 className={styles.cardTitle}>
                        {activePassageLabel ? `原文内容 · ${activePassageLabel}` : '原文内容'}
                      </h2>
                      <p className={styles.hint}>
                        {isImportedWeb
                          ? `网页：${resource.displayName}`
                          : `文件：${formatReadableFilePath(contentContext.relativePath, resource.displayName)}`}
                        {contentContext.truncated ? '（已按长度节选）' : ''}
                      </p>
                    </div>
                  </div>
                  {contentContext.passages.length === 0 ? (
                    <EmptyState
                      title="该位置暂无可展示的原文片段"
                      description="可以切换到「探索」页使用关键词搜索或调整页码/行号范围。"
                    />
                  ) : (
                    contentContext.passages.map((p, idx) => (
                      <pre key={`${p.evidenceId ?? 'passage'}-${idx}`} className={styles.contentExcerptPre}>
                        {p.text}
                      </pre>
                    ))
                  )}
                </div>
              ) : null}

              {/* Clean Outline Browser */}
              <div className={styles.card}>
                <div className={styles.pageHeader}>
                  <h2 className={styles.cardTitle}>文档目录</h2>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => setActiveTab('explore')}
                  >
                    打开全文搜索与高级探索 →
                  </button>
                </div>
                {outlineLoading ? (
                  <LoadingSkeleton label="正在加载目录..." rows={2} />
                ) : !outlineData || outlineData.documents.length === 0 ? (
                  <p className={styles.hint}>
                    {resource.type === 'GIT_REPOSITORY'
                      ? '可点击上方「打开全文搜索与高级探索」按文件路径、关键词或函数调用图浏览仓库。'
                      : '暂无结构化目录，可在上方按页码阅读或前往「探索」搜索全文。'}
                  </p>
                ) : (
                  <div className={styles.listStack}>
                    {outlineData.documents.map((doc) => (
                      <div key={doc.documentId} className={styles.listStack} style={{ gap: 6 }}>
                        <div className={styles.pageHeader}>
                          <strong>{formatReadableFilePath(doc.relativePath, resource.displayName)}</strong>
                          <span className={styles.hint}>
                            {doc.pageCount ? `${doc.pageCount} 页` : ''}
                            {doc.lineCount ? `${doc.lineCount} 行` : ''}
                          </span>
                        </div>
                        {doc.entries.length > 0 ? (
                          <ul className={styles.outlineItemList}>
                            {doc.entries.slice(0, 20).map((entry, entryIdx) => {
                              const locText = entry.page
                                ? `第 ${entry.page} 页`
                                : entry.lineStart
                                  ? `第 ${entry.lineStart}${entry.lineEnd && entry.lineEnd !== entry.lineStart ? `–${entry.lineEnd}` : ''} 行`
                                  : '';
                              const computeSectionLineEnd = (): number | undefined => {
                                if (!entry.lineStart) {
                                  return undefined;
                                }
                                let sectionEnd =
                                  entry.lineEnd && entry.lineEnd > entry.lineStart
                                    ? entry.lineEnd
                                    : undefined;
                                if (sectionEnd === undefined) {
                                  const nextHeading = doc.entries
                                    .slice(entryIdx + 1)
                                    .find(
                                      (cand) =>
                                        cand.lineStart !== null &&
                                        cand.lineStart !== undefined &&
                                        cand.lineStart > entry.lineStart! &&
                                        cand.level <= entry.level
                                    );
                                  if (nextHeading?.lineStart) {
                                    sectionEnd = Math.max(entry.lineStart, nextHeading.lineStart - 1);
                                  } else if (doc.lineCount && doc.lineCount >= entry.lineStart) {
                                    sectionEnd = doc.lineCount;
                                  } else {
                                    sectionEnd = entry.lineStart + 40;
                                  }
                                }
                                return Math.min(sectionEnd, entry.lineStart + 80);
                              };
                              return (
                                <li key={entry.structureId} className={styles.outlineItem}>
                                  <div>
                                    <span>{entry.title}</span>
                                    {locText ? (
                                      <span className={styles.hint} style={{ marginLeft: 8 }}>
                                        {locText}
                                      </span>
                                    ) : null}
                                  </div>
                                  {entry.evidenceId || entry.page || entry.lineStart ? (
                                    <button
                                      type="button"
                                      className={styles.linkBtn}
                                      onClick={() => {
                                        if (entry.page) {
                                          openPdfPage(entry.page, doc.relativePath);
                                        } else if (entry.lineStart) {
                                          const expandedLineEnd =
                                            computeSectionLineEnd() ?? entry.lineStart + 40;
                                          const passageLabel =
                                            expandedLineEnd > entry.lineStart
                                              ? `${entry.title} · 第 ${entry.lineStart} 行（小节第 ${entry.lineStart}–${expandedLineEnd} 行）`
                                              : `${entry.title} · 第 ${entry.lineStart} 行`;
                                          void handleReadPassage(
                                            {
                                              mode: 'range',
                                              path: doc.relativePath,
                                              revisionId: highlightedRevisionId,
                                              lineStart: entry.lineStart,
                                              lineEnd: expandedLineEnd,
                                              maxChars: 8000,
                                            },
                                            passageLabel
                                          );
                                        } else if (entry.evidenceId) {
                                          void handleReadPassage(
                                            {
                                              mode: 'surrounding',
                                              evidenceId: entry.evidenceId,
                                              revisionId: highlightedRevisionId,
                                              window: 1,
                                              maxChars: 6000,
                                            },
                                            entry.title
                                          );
                                        }
                                      }}
                                    >
                                      阅读片段
                                    </button>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      ) : null}

      {/* TAB 2: 版本 (Clean version history + Git short commits) */}
      {activeTab === 'versions' ? (
        <section className={styles.listStack} data-testid="resource-panel-versions">
          <div className={styles.pageHeader}>
            <h2 className={styles.cardTitle}>版本记录</h2>
            {resource.type === 'FILE' && canAppendVersion ? (
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => {
                  setUploadModalError(null);
                  setUploadModalOpen(true);
                }}
              >
                上传新版本
              </button>
            ) : null}
          </div>

          {resource.type === 'GIT_REPOSITORY' ? (
            <div className={styles.card}>
              <dl className={styles.metaList}>
                {resource.sourceMetadata?.repositoryUrl ? (
                  <div className={styles.metaItem}>
                    <dt>仓库地址</dt>
                    <dd className={styles.mono}>{resource.sourceMetadata.repositoryUrl}</dd>
                  </div>
                ) : null}
                {resource.sourceMetadata?.branch || resource.sourceMetadata?.refName ? (
                  <div className={styles.metaItem}>
                    <dt>跟踪分支 / 标签</dt>
                    <dd className={styles.mono}>
                      {resource.sourceMetadata.refName ?? resource.sourceMetadata.branch}
                    </dd>
                  </div>
                ) : null}
                {resource.sourceMetadata?.latestCommitSha ? (
                  <div className={styles.metaItem}>
                    <dt>当前 Commit</dt>
                    <dd className={styles.mono} title={resource.sourceMetadata.latestCommitSha}>
                      @{shortSha(resource.sourceMetadata.latestCommitSha, 7)}
                    </dd>
                  </div>
                ) : null}
                {resource.sourceMetadata?.lastSyncedAt ? (
                  <div className={styles.metaItem}>
                    <dt>最近同步</dt>
                    <dd title={resource.sourceMetadata.lastSyncedAt}>
                      {formatFriendlyTime(resource.sourceMetadata.lastSyncedAt)}
                    </dd>
                  </div>
                ) : null}
              </dl>
              <div>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => setActiveTab('diff')}
                >
                  查看完整提交历史与版本对比 →
                </button>
              </div>
            </div>
          ) : effectiveVersions.status === 'loading' ? (
            <LoadingSkeleton label="正在加载版本历史..." rows={2} />
          ) : effectiveVersions.status === 'error' && effectiveVersions.error ? (
            <ErrorAlert
              error={effectiveVersions.error}
              onRetry={() => setVersionsReloadTick((t) => t + 1)}
            />
          ) : effectiveVersions.data && effectiveVersions.data.items.length === 0 ? (
            <EmptyState
              title="暂无版本记录"
              description={
                resource.type === 'WEB_PAGE'
                  ? '网页链接仅保存地址信息，不包含文件版本。'
                  : '上传文档后会自动记录每个版本。'
              }
            />
          ) : effectiveVersions.data ? (
            <>
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="资料版本列表">
                  <thead>
                    <tr>
                      <th scope="col">版本</th>
                      <th scope="col">文件名</th>
                      <th scope="col">大小</th>
                      <th scope="col">状态</th>
                      <th scope="col">上传时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {effectiveVersions.data.items.map((ver) => {
                      const isTargetedVersion = Boolean(
                        highlightedVersionId && ver.id === highlightedVersionId
                      );
                      return (
                        <tr
                          key={ver.id}
                          data-testid={`version-row-${ver.versionNo}`}
                          className={isTargetedVersion ? styles.highlightedRow : undefined}
                        >
                          <td>
                            <div className={styles.itemTitleRow}>
                              <strong>v{ver.versionNo}</strong>
                              {isTargetedVersion ? (
                                <span
                                  className={styles.versionPill}
                                  data-testid="citation-target-version-badge"
                                >
                                  引用定位版本
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <strong>{ver.fileName ?? '—'}</strong>
                            {ver.sourceRevision ? (
                              <div className={styles.hint}>备注：{ver.sourceRevision}</div>
                            ) : null}
                          </td>
                          <td>{formatBytes(ver.sizeBytes)}</td>
                          <td>
                            <StatusBadge status={ver.status} />
                          </td>
                          <td title={ver.createdAt}>{formatFriendlyTime(ver.createdAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {effectiveVersions.data.total > effectiveVersions.data.pageSize ? (
                <Pagination
                  page={effectiveVersions.data.page}
                  pageSize={effectiveVersions.data.pageSize}
                  total={effectiveVersions.data.total}
                  onPageChange={setPage}
                  onPageSizeChange={(nextSize) => {
                    setPageSize(nextSize);
                    setPage(1);
                  }}
                  ariaLabel="版本历史分页"
                />
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}

      {/* TAB 3: 对比 (SourceEvolutionPanel) */}
      {activeTab === 'diff' && !isBookmark ? (
        isDeleted ? (
          <div className={styles.card} data-testid="resource-diff-deleted">
            <EmptyState
              title="此资料已删除，版本对比不可用"
              description="已删除资料受不可变删除保护，不再提供跨版本内容差异对比。"
            />
          </div>
        ) : (
          <SourceEvolutionPanel
            resourceId={resource.id}
            resourceType={resource.type}
            refreshTick={evolutionRefreshTick}
            isInitialSyncPending={
              resource.agentSyncStatus === 'SYNC_PENDING' && !resource.sourceMetadata?.kwSourceId
            }
            loadRevisions={loadRevisionsForPanel}
            runDiff={runDiffForPanel}
            onRevisionsLoaded={setLoadedRevisions}
          />
        )
      ) : null}

      {/* TAB 4: 探索 (ResourceExplorerPanel) */}
      {activeTab === 'explore' && !isBookmark ? (
        isDeleted ? (
          <div className={styles.card} data-testid="resource-explore-deleted">
            <EmptyState
              title="此资料已删除，探索与检索不可用"
              description="已删除资料受不可变删除保护，无法加载大纲、读取片段、全文搜索或分析调用关系。"
            />
          </div>
        ) : !isReadableInKw && loadedRevisions.length === 0 ? (
          <div className={styles.card} data-testid="resource-explore-unready">
            <EmptyState
              title={
                resource.agentSyncStatus === 'SYNC_PENDING'
                  ? resource.syncStage === 'QUEUED'
                    ? '正在排队等待处理，暂不可探索'
                    : '正在建立索引，暂不可探索'
                  : resource.agentSyncStatus === 'SYNC_FAILED'
                    ? '索引失败，暂不可探索'
                    : '暂未建立可用索引，无法探索'
              }
              description={
                resource.agentSyncStatus === 'SYNC_PENDING'
                  ? '待资料索引完成并变为「可以提问」后，即可使用目录浏览、全文搜索和调用图分析。'
                  : '请先在顶部重新同步或重新上传该资料，建立索引后再使用高级探索功能。'
              }
            />
          </div>
        ) : (
          <ResourceExplorerPanel
            resourceId={resource.id}
            resourceDisplayName={resource.displayName}
            revisions={loadedRevisions}
            initialRevisionId={highlightedRevisionId}
            getOutline={getOutlineForPanel}
            readContext={readContextForPanel}
            grepText={grepTextForPanel}
            traceCallGraph={traceCallGraphForPanel}
          />
        )
      ) : null}

      {/* Technical Details (Collapsed) */}
      <TechnicalDetails
        title="技术详情"
        testId="resource-technical-details"
        items={[
          { label: '资料 ID', value: resource.id },
          { label: '知识库 ID', value: kb.id },
          { label: '空间 ID', value: space.id },
          { label: '最新文件 SHA-256', value: resource.latestVersion?.checksumSha256 },
          { label: '最新版本 ID', value: resource.latestVersion?.id },
          { label: '媒体类型', value: resource.latestVersion?.mediaType, copyable: false },
          { label: '索引源 ID', value: resource.sourceMetadata?.kwSourceId },
          { label: '完整 Commit SHA', value: resource.sourceMetadata?.latestCommitSha },
          { label: '同步状态码', value: resource.agentSyncStatus, copyable: false },
          { label: '创建时间', value: resource.createdAt, copyable: false },
          { label: '更新时间', value: resource.updatedAt, copyable: false },
        ]}
      />

      {/* Upload New Version Modal */}
      <Modal
        open={uploadModalOpen}
        title="上传新版本"
        onClose={() => {
          if (!uploadingVersion) {
            setUploadModalOpen(false);
          }
        }}
        testId="upload-version-modal"
      >
        <div className={styles.noticeInfo} role="note">
          {currentFamilyText ? (
            <>
              当前资料格式为 <strong>{currentFamilyText}</strong>，新版本支持{' '}
              <code>{compatibleExts.join(' / ')}</code>（单文件上限 100 MiB）。
              <br />
              如需上传其他格式（例如把 PDF 和 Markdown 分开管理），请在知识库中作为新资料上传。
            </>
          ) : (
            <>
              支持格式：<code>{compatibleExts.join(' / ')}</code>（单文件上限{' '}
              {Math.round(MAX_UPLOAD_SIZE_BYTES / (1024 * 1024))} MiB）。
            </>
          )}
        </div>

        {hasFormatMismatchWarning && appendFile ? (
          <div
            className={styles.noticeWarning}
            role="alert"
            data-testid="format-mismatch-warning"
          >
            <strong>格式不兼容提示：</strong>
            你选择的「{appendFile.name}」与当前资料类型（{currentFamilyText}）不一致，无法合并到同一版本历史。请更换同格式文件，或在知识库中单独上传。
          </div>
        ) : null}

        {uploadModalError ? (
          friendlyModalErrText ? (
            <div
              className={styles.syncFailedBox}
              role="alert"
              data-testid="upload-version-format-error"
            >
              <strong>无法追加该文件</strong>
              <div>{friendlyModalErrText}</div>
            </div>
          ) : (
            <ErrorAlert error={uploadModalError} />
          )
        ) : null}

        <form className={styles.form} onSubmit={handleAppendFileVersion}>
          <div className={styles.field}>
            <label htmlFor="append-version-file" className={styles.label}>
              选择新版本文件
            </label>
            <input
              ref={fileInputRef}
              id="append-version-file"
              type="file"
              required
              accept={compatibleExts.join(',')}
              className={styles.input}
              disabled={!canAppendVersion || uploadingVersion}
              onChange={(e) => {
                setUploadModalError(null);
                setAppendFile(e.target.files?.[0] ?? null);
              }}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="append-version-revision" className={styles.label}>
              版本备注（可选）
            </label>
            <input
              id="append-version-revision"
              type="text"
              maxLength={128}
              className={styles.input}
              placeholder="例如：2026 年 12 月修订版"
              value={appendSourceRevision}
              disabled={!canAppendVersion || uploadingVersion}
              onChange={(e) => setAppendSourceRevision(e.target.value)}
            />
          </div>

          {uploadingVersion || uploadProgress ? (
            <div className={styles.liveProgressBox} role="status" aria-live="polite">
              <span>
                {uploadProgress && uploadProgress.percent !== null
                  ? `上传中 · ${uploadProgress.percent}%`
                  : '正在上传新版本文件...'}
              </span>
            </div>
          ) : null}

          <div className={styles.rowActions} style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={uploadingVersion}
              onClick={() => setUploadModalOpen(false)}
            >
              取消
            </button>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canAppendVersion || uploadingVersion || !appendFile || hasFormatMismatchWarning}
            >
              {uploadingVersion ? '上传中...' : '确认上传'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Manage Resource Modal (Rename, Archive/Restore, Delete) */}
      <Modal
        open={manageModalOpen}
        title="管理资料"
        onClose={() => {
          if (!mutating) {
            setManageModalOpen(false);
          }
        }}
        testId="manage-resource-modal"
      >
        <form className={styles.form} onSubmit={handleRenameResource}>
          <div className={styles.field}>
            <label htmlFor="resource-edit-display-name" className={styles.label}>
              资料名称
            </label>
            <div className={styles.inlineInputRow}>
              <input
                id="resource-edit-display-name"
                type="text"
                required
                minLength={1}
                maxLength={200}
                className={styles.input}
                value={editDisplayName}
                disabled={!canWrite || isDeleted || mutating}
                onChange={(e) => {
                  setEditDisplayName(e.target.value);
                  setRenameValidationError(null);
                }}
              />
              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={
                  !canWrite ||
                  isDeleted ||
                  mutating ||
                  editDisplayName.trim() === resource.displayName
                }
              >
                保存名称
              </button>
            </div>
            {renameValidationError ? (
              <div className={styles.noticeWarning} role="alert" data-testid="rename-display-name-error">
                {renameValidationError}
              </div>
            ) : (
              <p className={styles.hint}>
                支持普通名称或安全的 owner/repo 格式，不能包含反斜杠、盘符或多级路径。
              </p>
            )}
          </div>
        </form>

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />

        <div className={styles.listStack}>
          <div className={styles.pageHeader}>
            <div>
              <strong>{isArchived ? '恢复资料' : '归档资料'}</strong>
              <p className={styles.hint}>
                {isArchived
                  ? '恢复后可继续上传新版本并在知识库中正常使用。'
                  : '归档后不会再被修改，随时可以恢复。'}
              </p>
            </div>
            {isArchived ? (
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={!canWrite || isDeleted || mutating}
                onClick={() =>
                  void handlePatchStatus(resource.latestVersion ? 'STORED' : 'REGISTERED')
                }
              >
                恢复资料
              </button>
            ) : (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={!canWrite || isDeleted || mutating}
                onClick={() => void handlePatchStatus('ARCHIVED')}
              >
                归档资料
              </button>
            )}
          </div>

          <div className={styles.pageHeader}>
            <div>
              <strong>删除资料</strong>
              <p className={styles.hint}>删除后将从知识库检索范围中移除，且不可撤销。</p>
            </div>
            <button
              type="button"
              className={styles.btnDanger}
              disabled={!canWrite || isDeleted || mutating}
              onClick={() => void handleSoftDelete()}
            >
              删除资料
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
