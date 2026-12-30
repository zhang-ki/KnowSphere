import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import type { UploadTransferProgress } from '../api/platformApi';
import type {
  GitRefKind,
  KnowledgeBase,
  KnowledgeBaseStatus,
  RegisterableResourceType,
  Resource,
  ResourceListResponse,
  ResourcePatchStatus,
  ResourceStatus,
  ResourceType,
  Space,
} from '../api/types';
import { ActionMenu, type ActionMenuItem } from '../components/ActionMenu';
import { IconFile, IconGitBranch, IconGlobe, IconPlus } from '../components/Icons';
import { Modal } from '../components/Modal';
import { Pagination } from '../components/Pagination';
import { AgentSyncBadge, StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { TechnicalDetails } from '../components/TechnicalDetails';
import {
  canEditOrArchiveKnowledgeBase,
  canWriteSpaceContent,
  useAppContext,
} from '../context/AppContext';
import { formatBytes, formatFriendlyTime, shortSha } from '../utils/format';
import { validateResourceDisplayName } from '../utils/resourceName';
import { ALLOWED_UPLOAD_EXTENSIONS } from '../utils/uploadConstants';
import styles from './Pages.module.css';

interface KbHeadState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  space: Space | null;
  kb: KnowledgeBase | null;
  error: PlatformApiError | null;
}

interface ResourcesQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: ResourceListResponse | null;
  error: PlatformApiError | null;
}

export function KnowledgeBaseDetailPage(): React.ReactElement {
  const { spaceId = '', knowledgeBaseId = '' } = useParams<{
    spaceId: string;
    knowledgeBaseId: string;
  }>();
  const { api, persona, selectSpace } = useAppContext();

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [headRefreshTick, setHeadRefreshTick] = useState(0);
  const [resourcesReloadTick, setResourcesReloadTick] = useState(0);

  // Resource list filters
  const [typeFilter, setTypeFilter] = useState<'ALL' | ResourceType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ResourceStatus>('ALL');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Modals
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // KnowledgeBase edit state
  const [editKbName, setEditKbName] = useState('');
  const [editKbDesc, setEditKbDesc] = useState('');
  const [editKbStatus, setEditKbStatus] = useState<KnowledgeBaseStatus>('ACTIVE');
  const [savingKb, setSavingKb] = useState(false);

  // Register WEB_PAGE / GIT_REPOSITORY form state
  const [regType, setRegType] = useState<RegisterableResourceType | 'WEB_IMPORT'>('GIT_REPOSITORY');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regWebUrl, setRegWebUrl] = useState('');
  const [regRepoUrl, setRegRepoUrl] = useState('');
  const [regRefKind, setRegRefKind] = useState<GitRefKind>('branch');
  const [regRefName, setRegRefName] = useState('');
  const [regIdempotencyKey, setRegIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [registering, setRegistering] = useState(false);
  const [registerModalError, setRegisterModalError] = useState<PlatformApiError | null>(null);

  // File upload form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadDisplayName, setUploadDisplayName] = useState('');
  const [uploadResourceId, setUploadResourceId] = useState('');
  const [uploadSourceRevision, setUploadSourceRevision] = useState('');
  const [uploadIdempotencyKey, setUploadIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [uploading, setUploading] = useState(false);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadTransferProgress | null>(null);
  const [uploadModalError, setUploadModalError] = useState<PlatformApiError | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Row action state
  const [mutatingResourceId, setMutatingResourceId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; error: PlatformApiError } | null>(
    null
  );
  const [actionNotice, setActionNotice] = useState<{ key: string; text: string } | null>(null);

  const headKey = `${persona}:${spaceId}:${knowledgeBaseId}:${headReloadTick}`;
  const resourcesBaseKey = `${persona}:${spaceId}:${knowledgeBaseId}:${typeFilter}:${statusFilter}:${includeArchived}:${keyword.trim()}:${page}:${pageSize}`;
  const resourcesKey = `${resourcesBaseKey}:${resourcesReloadTick}`;

  const [headState, setHeadState] = useState<KbHeadState>({
    key: headKey,
    status: 'loading',
    space: null,
    kb: null,
    error: null,
  });

  const [resourcesState, setResourcesState] = useState<ResourcesQueryState>({
    key: resourcesKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const headSeqRef = useRef(0);
  const resourcesSeqRef = useRef(0);
  const currentHeadKeyRef = useRef(headKey);
  currentHeadKeyRef.current = headKey;
  const currentResourcesKeyRef = useRef(resourcesKey);
  currentResourcesKeyRef.current = resourcesKey;
  const selectSpaceRef = useRef(selectSpace);
  selectSpaceRef.current = selectSpace;

  useEffect(() => {
    setPage(1);
    setSelectedFile(null);
    setUploadProgress(null);
    setUploadingFileName(null);
    setUploadDisplayName('');
    setUploadResourceId('');
    setUploadSourceRevision('');
    setUploadModalOpen(false);
    setRegisterModalOpen(false);
    setSettingsModalOpen(false);
    setUploadModalError(null);
    setRegisterModalError(null);
    setRegDisplayName('');
    setRegWebUrl('');
    setRegRepoUrl('');
    setRegRefKind('branch');
    setRegRefName('');
  }, [spaceId, knowledgeBaseId, persona]);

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
            error: null,
          }
    );

    Promise.all([
      api.getSpace(spaceId, controller.signal),
      api.getKnowledgeBase(knowledgeBaseId, controller.signal),
    ])
      .then(([space, kb]) => {
        if (
          controller.signal.aborted ||
          mySeq !== headSeqRef.current ||
          currentHeadKeyRef.current !== keySnapshot
        ) {
          return;
        }
        if (kb.spaceId !== space.id) {
          setHeadState({
            key: keySnapshot,
            status: 'error',
            space: null,
            kb: null,
            error: new PlatformApiError(404, {
              code: 'NOT_FOUND',
              message: '请求的知识库不属于当前空间',
              requestId: 'client-space-kb-mismatch',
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
          error: null,
        });
        setEditKbName(kb.name);
        setEditKbDesc(kb.description ?? '');
        setEditKbStatus(kb.status);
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
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, spaceId, knowledgeBaseId, headKey, headRefreshTick]);

  useEffect(() => {
    const controller = new AbortController();
    resourcesSeqRef.current += 1;
    const mySeq = resourcesSeqRef.current;
    const keySnapshot = resourcesKey;

    setResourcesState((prev) =>
      prev.key.startsWith(`${resourcesBaseKey}:`) && prev.status === 'ready'
        ? prev
        : {
            key: keySnapshot,
            status: 'loading',
            data: null,
            error: null,
          }
    );

    api
      .listResources(
        knowledgeBaseId,
        {
          type: typeFilter === 'ALL' ? undefined : typeFilter,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          includeArchived,
          q: keyword.trim() || undefined,
          page,
          pageSize,
        },
        controller.signal
      )
      .then((res) => {
        if (
          controller.signal.aborted ||
          mySeq !== resourcesSeqRef.current ||
          currentResourcesKeyRef.current !== keySnapshot
        ) {
          return;
        }
        setResourcesState({
          key: keySnapshot,
          status: 'ready',
          data: res,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== resourcesSeqRef.current) {
          return;
        }
        setResourcesState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [
    api,
    knowledgeBaseId,
    typeFilter,
    statusFilter,
    includeArchived,
    keyword,
    page,
    pageSize,
    resourcesBaseKey,
    resourcesKey,
  ]);

  const effectiveHead: KbHeadState =
    headState.key === headKey
      ? headState
      : { key: headKey, status: 'loading', space: null, kb: null, error: null };

  const effectiveResources: ResourcesQueryState =
    resourcesState.key.startsWith(`${resourcesBaseKey}:`)
      ? resourcesState
      : { key: resourcesKey, status: 'loading', data: null, error: null };

  const hasPendingSyncResources = Boolean(
    effectiveResources.status === 'ready' &&
      effectiveResources.data?.items.some(
        (item) =>
          item.status !== 'DELETED' &&
          item.agentSyncStatus === 'SYNC_PENDING'
      )
  );

  // Auto-poll resources while any item is indexing
  useEffect(() => {
    if (!hasPendingSyncResources) {
      return;
    }
    const keySnapshot = resourcesKey;
    const controller = new AbortController();
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const maxAttempts = 60;

    const scheduleNext = () => {
      if (controller.signal.aborted || attempts >= maxAttempts) {
        return;
      }
      timerId = setTimeout(() => {
        attempts += 1;
        api
          .listResources(
            knowledgeBaseId,
            {
              type: typeFilter === 'ALL' ? undefined : typeFilter,
              status: statusFilter === 'ALL' ? undefined : statusFilter,
              includeArchived,
              q: keyword.trim() || undefined,
              page,
              pageSize,
            },
            controller.signal
          )
          .then((polled) => {
            if (controller.signal.aborted || currentResourcesKeyRef.current !== keySnapshot) {
              return;
            }
            setResourcesState({
              key: keySnapshot,
              status: 'ready',
              data: polled,
              error: null,
            });
            const stillPending = polled.items.some(
              (item) =>
                item.status !== 'DELETED' &&
                item.agentSyncStatus === 'SYNC_PENDING'
            );
            if (stillPending) {
              scheduleNext();
            } else {
              setHeadRefreshTick((t) => t + 1);
            }
          })
          .catch((err) => {
            if (isAbortError(err) || controller.signal.aborted) {
              return;
            }
            scheduleNext();
          });
      }, 2000);
    };

    scheduleNext();

    return () => {
      controller.abort();
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, [
    api,
    knowledgeBaseId,
    typeFilter,
    statusFilter,
    includeArchived,
    keyword,
    page,
    pageSize,
    resourcesKey,
    hasPendingSyncResources,
  ]);

  const scopedError = actionError && actionError.key === headKey ? actionError.error : null;
  const scopedNotice = actionNotice && actionNotice.key === headKey ? actionNotice.text : null;

  const handleUpdateKb = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (savingKb) {
        return;
      }
      const keySnapshot = headKey;
      setSavingKb(true);
      setActionError(null);
      setActionNotice(null);

      try {
        const updated = await api.updateKnowledgeBase(knowledgeBaseId, {
          name: editKbName.trim(),
          description: editKbDesc.trim() || null,
          status: editKbStatus,
        });
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已保存知识库「${updated.name}」的设置。`,
        });
        setSettingsModalOpen(false);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setSavingKb(false);
        }
      }
    },
    [api, knowledgeBaseId, headKey, editKbName, editKbDesc, editKbStatus, savingKb]
  );

  const handleRegisterResource = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (registering) {
        return;
      }
      const nameErr = validateResourceDisplayName(regDisplayName, {
        required: regType !== 'WEB_IMPORT',
      });
      if (nameErr) {
        setRegisterModalError(
          new PlatformApiError(400, {
            code: 'INVALID_ARGUMENT',
            message: nameErr,
            requestId: 'client-display-name-validation',
            details: [
              {
                field: 'displayName',
                reason: 'INVALID_PATH_SEPARATOR',
                code: 'INVALID_DISPLAY_NAME',
                message: '资料名称不符合安全命名规范',
              },
            ],
          })
        );
        return;
      }
      const keySnapshot = headKey;
      setRegistering(true);
      setRegisterModalError(null);
      setActionError(null);
      setActionNotice(null);

      try {
        const idempotencyKey = regIdempotencyKey.trim() || generateIdempotencyKey();
        const trimmedRefName = regRefName.trim() || null;
        const source =
          regType === 'WEB_PAGE'
            ? {
                url: regWebUrl.trim(),
                repositoryUrl: null,
                branch: null,
                revisionHint: null,
              }
            : {
                url: null,
                repositoryUrl: regRepoUrl.trim(),
                refKind: regRefKind,
                refName: trimmedRefName,
                isPrivate: false,
                branch: regRefKind === 'branch' ? trimmedRefName : null,
                revisionHint: regRefKind !== 'branch' ? trimmedRefName : null,
              };

        const created = regType === 'WEB_IMPORT'
          ? await api.importWebPage(knowledgeBaseId, {
              url: regWebUrl.trim(),
              displayName: regDisplayName.trim() || undefined,
            }, idempotencyKey)
          : await api.registerResource(knowledgeBaseId, {
              type: regType,
              displayName: regDisplayName.trim(),
              source,
            }, idempotencyKey);

        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text:
            regType === 'WEB_IMPORT'
              ? `已导入网页「${created.displayName}」，正在建立索引，完成后即可提问。`
              : created.type === 'WEB_PAGE'
              ? `已保存网页链接「${created.displayName}」。`
              : `已导入代码仓库「${created.displayName}」，正在建立索引，完成后即可提问。`,
        });
        setRegDisplayName('');
        setRegWebUrl('');
        setRegRepoUrl('');
        setRegRefKind('branch');
        setRegRefName('');
        setRegIdempotencyKey(generateIdempotencyKey());
        setRegisterModalOpen(false);
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setRegisterModalError(toPlatformApiError(err));
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setRegistering(false);
        }
      }
    },
    [
      api,
      knowledgeBaseId,
      headKey,
      regType,
      regDisplayName,
      regWebUrl,
      regRepoUrl,
      regRefKind,
      regRefName,
      regIdempotencyKey,
      registering,
    ]
  );

  const handleUploadFile = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (uploading || !selectedFile) {
        return;
      }
      const uploadNameErr = validateResourceDisplayName(uploadDisplayName, {
        required: false,
      });
      if (uploadNameErr) {
        setUploadModalError(
          new PlatformApiError(400, {
            code: 'INVALID_ARGUMENT',
            message: uploadNameErr,
            requestId: 'client-upload-display-name-validation',
            details: [
              {
                field: 'displayName',
                reason: 'INVALID_PATH_SEPARATOR',
                code: 'INVALID_DISPLAY_NAME',
                message: '资料名称不符合安全命名规范',
              },
            ],
          })
        );
        return;
      }
      const keySnapshot = headKey;
      setUploading(true);
      setUploadingFileName(uploadDisplayName.trim() || selectedFile.name);
      setUploadProgress(null);
      setUploadModalError(null);
      setActionError(null);
      setActionNotice(null);

      try {
        const uploaded = await api.uploadFileResource(knowledgeBaseId, {
          file: selectedFile,
          resourceId: uploadResourceId.trim() || null,
          displayName: uploadDisplayName.trim() || null,
          sourceRevision: uploadSourceRevision.trim() || null,
          idempotencyKey: uploadIdempotencyKey.trim() || undefined,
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
          text: `「${uploaded.displayName}」上传完成，正在建立索引，完成后即可在会话中提问。`,
        });
        setSelectedFile(null);
        setUploadProgress(null);
        setUploadDisplayName('');
        setUploadResourceId('');
        setUploadSourceRevision('');
        setUploadIdempotencyKey(generateIdempotencyKey());
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        setUploadModalOpen(false);
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setUploadModalError(toPlatformApiError(err));
          setUploadProgress(null);
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setUploading(false);
          setUploadingFileName(null);
        }
      }
    },
    [
      api,
      knowledgeBaseId,
      headKey,
      selectedFile,
      uploadResourceId,
      uploadDisplayName,
      uploadSourceRevision,
      uploadIdempotencyKey,
      uploading,
    ]
  );

  const handlePatchResourceStatus = useCallback(
    async (resource: Resource, targetStatus: ResourcePatchStatus) => {
      if (mutatingResourceId) {
        return;
      }
      const keySnapshot = headKey;
      setMutatingResourceId(resource.id);
      setActionError(null);
      setActionNotice(null);

      try {
        const updated = await api.updateResource(resource.id, { status: targetStatus });
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text:
            updated.status === 'ARCHIVED'
              ? `已归档资料「${updated.displayName}」。`
              : `已恢复资料「${updated.displayName}」。`,
        });
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
          setResourcesReloadTick((t) => t + 1);
          setHeadRefreshTick((t) => t + 1);
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutatingResourceId(null);
        }
      }
    },
    [api, headKey, mutatingResourceId]
  );

  const handleRefreshGitResource = useCallback(
    async (resource: Resource) => {
      if (mutatingResourceId) {
        return;
      }
      const keySnapshot = headKey;
      setMutatingResourceId(resource.id);
      setActionError(null);
      setActionNotice(null);

      try {
        const refreshed = await api.refreshResource(
          resource.id,
          resource.agentSyncStatus === 'SYNC_FAILED' ? { retryFailed: true } : undefined
        );
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text:
            refreshed.syncStatus === 'SYNC_PENDING'
              ? `已开始重新同步「${resource.displayName}」，正在建立索引...`
              : `仓库「${resource.displayName}」已是最新状态。`,
        });
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
          setResourcesReloadTick((t) => t + 1);
          setHeadRefreshTick((t) => t + 1);
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutatingResourceId(null);
        }
      }
    },
    [api, headKey, mutatingResourceId]
  );

  const handleReimportWebResource = useCallback(
    async (resource: Resource) => {
      if (mutatingResourceId) {
        return;
      }
      const keySnapshot = headKey;
      setMutatingResourceId(resource.id);
      setActionError(null);
      setActionNotice(null);

      try {
        const updated = await api.importWebPage(
          knowledgeBaseId,
          { resourceId: resource.id },
          generateIdempotencyKey()
        );
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text:
            updated.agentSyncStatus === 'SYNCED'
              ? `网页「${resource.displayName}」正文未变化，已保留当前版本。`
              : `已保存「${resource.displayName}」最新正文，正在重新建立索引...`,
        });
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
          setResourcesReloadTick((t) => t + 1);
          setHeadRefreshTick((t) => t + 1);
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutatingResourceId(null);
        }
      }
    },
    [api, headKey, knowledgeBaseId, mutatingResourceId]
  );

  const handleSyncFileResource = useCallback(
    async (resource: Resource) => {
      if (mutatingResourceId) {
        return;
      }
      const keySnapshot = headKey;
      setMutatingResourceId(resource.id);
      setActionError(null);
      setActionNotice(null);

      try {
        const refreshed = await api.refreshResource(resource.id);
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text:
            refreshed.syncStatus === 'SYNCED'
              ? `文件「${resource.displayName}」已完成索引同步，现在可以提问。`
              : `已为「${resource.displayName}」发起索引补同步，正在建立索引...`,
        });
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutatingResourceId(null);
        }
      }
    },
    [api, headKey, mutatingResourceId]
  );

  const handleSoftDeleteResource = useCallback(
    async (resource: Resource) => {
      if (mutatingResourceId) {
        return;
      }
      const keySnapshot = headKey;
      setMutatingResourceId(resource.id);
      setActionError(null);
      setActionNotice(null);

      try {
        const deleted = await api.deleteResource(resource.id);
        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已删除资料「${deleted.displayName}」。`,
        });
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setMutatingResourceId(null);
        }
      }
    },
    [api, headKey, mutatingResourceId]
  );

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载知识库..." rows={3} />;
  }

  if (effectiveHead.status === 'error' && effectiveHead.error) {
    return (
      <div className={styles.page}>
        <ErrorAlert
          error={effectiveHead.error}
          onRetry={() => setHeadReloadTick((t) => t + 1)}
        />
        <div className={styles.itemActions}>
          <Link to={`/spaces/${spaceId}`} className={styles.btnSecondary}>
            返回空间
          </Link>
        </div>
      </div>
    );
  }

  const space = effectiveHead.space;
  const kb = effectiveHead.kb;
  if (!space || !kb) {
    return <EmptyState title="未找到知识库" description="目标知识库不存在或无访问权限。" />;
  }

  const canWrite = space.status === 'ACTIVE' && canWriteSpaceContent(space.role);
  const canEditKb = space.status === 'ACTIVE' && canEditOrArchiveKnowledgeBase(space.role);
  const isKbArchived = kb.status === 'ARCHIVED';
  const canMutateResources = canWrite && !isKbArchived;

  const readyCount =
    typeof kb.searchableResourceCount === 'number'
      ? kb.searchableResourceCount
      : (effectiveResources.data?.items ?? []).filter(
          (r) =>
            r.status !== 'DELETED' &&
            r.status !== 'ARCHIVED' &&
            (r.agentSyncStatus === 'SYNCED' ||
              (Boolean(r.sourceMetadata?.lastSyncedAt && r.sourceMetadata?.kwSourceId) &&
                (r.agentSyncStatus === 'SYNC_PENDING' ||
                  r.agentSyncStatus === 'SYNC_FAILED')))
        ).length;
  const indexingCount = kb.indexingResourceCount ?? 0;
  const failedCount = kb.failedResourceCount ?? 0;
  const pendingLegacyCount =
    typeof kb.searchableResourceCount === 'number'
      ? Math.max(
          0,
          kb.resourceCount -
            (kb.searchableResourceCount ?? 0) -
            (kb.indexingResourceCount ?? 0) -
            (kb.failedResourceCount ?? 0) -
            (kb.bookmarkResourceCount ?? 0) -
            (kb.archivedResourceCount ?? 0)
        )
      : (effectiveResources.data?.items ?? []).filter(
          (r) =>
            r.status !== 'DELETED' &&
            r.status !== 'ARCHIVED' &&
            r.agentSyncStatus === 'SYNC_PENDING_CONTRACT'
        ).length;

  return (
    <div
      className={styles.page}
      data-testid={`kb-detail-${kb.id}`}
      data-space-id={space.id}
    >
      {/* Clean Page Header */}
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{kb.name}</h1>
            {isKbArchived ? <StatusBadge status={kb.status} /> : null}
          </div>
          <p className={styles.pageSubtitle}>
            <Link to={`/spaces/${space.id}`}>{space.name}</Link> · 共 {kb.resourceCount} 份资料
            {readyCount > 0 ? ` · ${readyCount} 份可提问` : ''}
            {indexingCount > 0 ? ` · ${indexingCount} 份索引中` : ''}
            {pendingLegacyCount > 0 ? ` · ${pendingLegacyCount} 份待同步` : ''}
            {failedCount > 0 ? ` · ${failedCount} 份失败` : ''}
            {kb.description ? ` · ${kb.description}` : ''}
          </p>
        </div>

        <div className={styles.headerActions}>
          {canMutateResources ? (
            <>
              <button
                type="button"
                className={styles.btnPrimary}
                data-testid="open-upload-file-modal-btn"
                onClick={() => {
                  setUploadResourceId('');
                  setUploadModalError(null);
                  setUploadModalOpen(true);
                }}
              >
                <IconPlus size={15} />
                <span>上传文件</span>
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                data-testid="open-register-source-modal-btn"
                onClick={() => {
                  setRegisterModalError(null);
                  setRegisterModalOpen(true);
                }}
              >
                导入仓库 / 网页
              </button>
            </>
          ) : null}
          {canMutateResources ? (
            <Link to={`/spaces/${space.id}/sessions?kbId=${encodeURIComponent(kb.id)}`} className={styles.btnGhost}>
              去提问
            </Link>
          ) : null}
          {canEditKb ? (
            <button
              type="button"
              className={styles.btnGhost}
              data-testid="open-kb-settings-modal-btn"
              onClick={() => setSettingsModalOpen(true)}
            >
              设置
            </button>
          ) : null}
        </div>
      </div>

      {!canWrite ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="resource-permission-readonly-notice"
        >
          {space.status === 'ARCHIVED'
            ? '当前空间已归档，仅可浏览资料和查看版本。'
            : '你是当前空间的只读成员，可以浏览资料和查看版本，但不能上传或修改资料。'}
        </div>
      ) : null}

      {isKbArchived ? (
        <div className={styles.noticeWarning} role="status" data-testid="kb-archived-notice">
          当前知识库已归档，无法上传新文件或导入仓库。如需继续使用，请在「知识库设置」中恢复。
        </div>
      ) : null}

      {scopedNotice ? (
        <div className={styles.noticeSuccess} role="status" data-testid="resource-action-notice">
          {scopedNotice}
        </div>
      ) : null}

      {scopedError ? <ErrorAlert error={scopedError} /> : null}

      {/* Live Uploading Banner */}
      {uploading && uploadingFileName ? (
        <div
          className={styles.liveProgressBox}
          role="status"
          aria-live="polite"
          data-testid="kb-uploading-banner"
        >
          <div className={styles.itemTitleRow}>
            <AgentSyncBadge status="SYNC_PENDING" uploading />
            <strong>{uploadingFileName}</strong>
            <span>
              {uploadProgress && uploadProgress.percent !== null
                ? `已上传 ${uploadProgress.percent}%`
                : '正在上传至知识库...'}
            </span>
          </div>
          {uploadProgress && uploadProgress.percent !== null ? (
            <div className={styles.progressBarTrack}>
              <div
                className={styles.progressBarFill}
                style={{ width: `${uploadProgress.percent}%` }}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Clean Filter Bar */}
      <section className={styles.filterBar} role="search" aria-label="资料筛选">
        <div className={styles.field}>
          <label htmlFor="filter-resource-keyword" className={styles.label}>
            搜索资料
          </label>
          <input
            id="filter-resource-keyword"
            type="search"
            maxLength={120}
            className={styles.input}
            placeholder="按文件名或名称搜索..."
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="filter-resource-type" className={styles.label}>
            类型
          </label>
          <select
            id="filter-resource-type"
            className={styles.select}
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as 'ALL' | ResourceType);
              setPage(1);
            }}
          >
            <option value="ALL">全部类型</option>
            <option value="FILE">文档文件</option>
            <option value="GIT_REPOSITORY">Git 仓库</option>
            <option value="WEB_PAGE">网页链接</option>
          </select>
        </div>

        <div className={styles.field}>
          <label htmlFor="filter-resource-status" className={styles.label}>
            状态
          </label>
          <select
            id="filter-resource-status"
            className={styles.select}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'ALL' | ResourceStatus);
              setPage(1);
            }}
          >
            <option value="ALL">使用中</option>
            <option value="ARCHIVED">已归档</option>
            <option value="DELETED">已删除</option>
          </select>
        </div>

        <label
          htmlFor="filter-include-archived"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 0' }}
        >
          <input
            id="filter-include-archived"
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => {
              setIncludeArchived(e.target.checked);
              setPage(1);
            }}
          />
          <span className={styles.label}>包含已归档</span>
        </label>
      </section>

      {/* Resource List */}
      <section className={styles.listStack} aria-labelledby="resource-directory-heading">
        <div className={styles.pageHeader}>
          <h2 id="resource-directory-heading" className={styles.cardTitle}>
            资料列表
          </h2>
          {hasPendingSyncResources ? (
            <span className={styles.hint} data-testid="kb-indexing-hint">
              有资料正在建立索引，状态将自动更新为「可以提问」...
            </span>
          ) : null}
        </div>

        {effectiveResources.status === 'loading' ? (
          <LoadingSkeleton label="正在加载资料列表..." rows={3} />
        ) : effectiveResources.status === 'error' && effectiveResources.error ? (
          <ErrorAlert
            error={effectiveResources.error}
            onRetry={() => setResourcesReloadTick((t) => t + 1)}
          />
        ) : effectiveResources.data && effectiveResources.data.items.length === 0 ? (
          keyword.trim() || typeFilter !== 'ALL' || statusFilter !== 'ALL' || includeArchived ? (
            <EmptyState
              title="没有符合当前筛选条件的资料"
              description="请尝试调整搜索词、类型或状态筛选，或点击下方按钮清除筛选查看全部使用中资料。"
              action={
                <button
                  type="button"
                  className={styles.btnSecondary}
                  data-testid="clear-resource-filters-btn"
                  onClick={() => {
                    setKeyword('');
                    setTypeFilter('ALL');
                    setStatusFilter('ALL');
                    setIncludeArchived(false);
                    setPage(1);
                  }}
                >
                  清除筛选
                </button>
              }
            />
          ) : (
            <EmptyState
              title="还没有资料"
              description="点击右上角「上传文件」或「导入仓库 / 网页」，等状态变为「可以提问」后即可在会话中发问。"
              action={
                canMutateResources ? (
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={() => {
                      setUploadResourceId('');
                      setUploadModalError(null);
                      setUploadModalOpen(true);
                    }}
                  >
                    上传第一份文档
                  </button>
                ) : undefined
              }
            />
          )
        ) : effectiveResources.data ? (
          <>
            <div className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.resourceTable}`} aria-label="知识库资料列表">
                <thead>
                  <tr>
                    <th scope="col">资料名称</th>
                    <th scope="col" style={{ width: 170 }}>状态</th>
                    <th scope="col" style={{ width: 72 }}>版本</th>
                    <th scope="col" style={{ width: 132 }}>更新时间</th>
                    <th scope="col" style={{ width: 48 }}>
                      <span className="sr-only">操作</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {uploading && uploadingFileName ? (
                    <tr className={styles.uploadingRow} data-testid="uploading-resource-row">
                      <td className={styles.resourceNameCell}>
                        <div className={styles.resourceTitleRow}>
                          <span className={styles.resourceTitleIcon}>
                            <IconFile size={15} />
                          </span>
                          <strong className={styles.resourceTitleLink} title={uploadingFileName}>
                            {uploadingFileName}
                          </strong>
                        </div>
                      </td>
                      <td>
                        <AgentSyncBadge status="SYNC_PENDING" uploading />
                      </td>
                      <td>—</td>
                      <td>刚刚</td>
                      <td>
                        <span className={styles.hint}>…</span>
                      </td>
                    </tr>
                  ) : null}

                  {effectiveResources.data.items.map((res) => {
                    const isDeleted = res.status === 'DELETED';
                    const isArchived = res.status === 'ARCHIVED';
                    const isFailed = res.agentSyncStatus === 'SYNC_FAILED';
                    const isBookmark =
                      res.type === 'WEB_PAGE' &&
                      res.sourceMetadata?.registrationMode !== 'KW_SYNCED';
                    const isImportedWeb =
                      res.type === 'WEB_PAGE' &&
                      res.sourceMetadata?.registrationMode === 'KW_SYNCED';
                    const hasPreviousSynced = Boolean(
                      res.sourceMetadata?.lastSyncedAt && res.sourceMetadata?.kwSourceId
                    );
                    const rowBusy = mutatingResourceId === res.id;

                    const rowMenuItems: ActionMenuItem[] = [
                      {
                        key: 'view',
                        label: '查看详情',
                        to: `/spaces/${space.id}/knowledge-bases/${kb.id}/resources/${res.id}`,
                      },
                    ];

                    if (isFailed && res.type === 'FILE' && canMutateResources && !isDeleted && !isArchived) {
                      rowMenuItems.push({
                        key: 'reupload',
                        label: '重新上传',
                        onClick: () => {
                          setUploadResourceId(res.id);
                          setUploadModalError(null);
                          setUploadModalOpen(true);
                        },
                      });
                    }
                    if (res.type === 'GIT_REPOSITORY' && !isFailed && !isDeleted && !isArchived && canMutateResources) {
                      rowMenuItems.push({
                        key: 'refresh-git',
                        label: rowBusy ? '同步中…' : '刷新仓库',
                        disabled: rowBusy,
                        testId: `refresh-git-btn-${res.id}`,
                        onClick: () => void handleRefreshGitResource(res),
                      });
                    }
                    if (isImportedWeb && !isFailed && !isDeleted && !isArchived && canMutateResources) {
                      rowMenuItems.push({
                        key: 'reimport-web',
                        label: rowBusy ? '导入中…' : '重新导入',
                        disabled: rowBusy || res.agentSyncStatus === 'SYNC_PENDING',
                        testId: `reimport-web-btn-${res.id}`,
                        onClick: () => void handleReimportWebResource(res),
                      });
                    }
                    if (!isDeleted && canWrite) {
                      rowMenuItems.push({
                        key: isArchived ? 'restore' : 'archive',
                        label: isArchived ? '恢复' : '归档',
                        disabled: rowBusy,
                        dividerBefore: true,
                        onClick: () =>
                          void handlePatchResourceStatus(
                            res,
                            isArchived
                              ? res.latestVersion
                                ? 'STORED'
                                : 'REGISTERED'
                              : 'ARCHIVED'
                          ),
                      });
                      rowMenuItems.push({
                        key: 'delete',
                        label: '删除',
                        danger: true,
                        disabled: rowBusy,
                        onClick: () => void handleSoftDeleteResource(res),
                      });
                    }

                    return (
                      <tr key={res.id} data-testid={`resource-row-${res.id}`}>
                        <td className={styles.resourceNameCell}>
                          <div className={styles.resourceTitleRow}>
                            <span className={styles.resourceTitleIcon}>
                              {res.type === 'GIT_REPOSITORY' ? (
                                <IconGitBranch size={15} />
                              ) : res.type === 'WEB_PAGE' ? (
                                <IconGlobe size={15} />
                              ) : (
                                <IconFile size={15} />
                              )}
                            </span>
                            <Link
                              to={`/spaces/${space.id}/knowledge-bases/${kb.id}/resources/${res.id}`}
                              className={styles.resourceTitleLink}
                              title={res.displayName}
                            >
                              {res.displayName}
                            </Link>
                          </div>
                          {res.latestVersion ? (
                            <div
                              className={`${styles.hint} ${styles.resourceSubHint}`}
                              title={res.latestVersion.fileName ?? undefined}
                            >
                              {res.latestVersion.fileName ?? ''}
                              {res.latestVersion.sizeBytes
                                ? ` · ${formatBytes(res.latestVersion.sizeBytes)}`
                                : ''}
                            </div>
                          ) : res.sourceMetadata?.repositoryUrl ? (
                            <div
                              className={`${styles.hint} ${styles.resourceSubHint}`}
                              title={res.sourceMetadata.repositoryUrl}
                            >
                              {res.sourceMetadata.repositoryUrl}
                            </div>
                          ) : res.sourceMetadata?.url ? (
                            <div
                              className={`${styles.hint} ${styles.resourceSubHint}`}
                              title={res.sourceMetadata.url}
                            >
                              {res.sourceMetadata.url}
                            </div>
                          ) : null}
                        </td>

                        <td>
                          <div className={styles.statusCellStack}>
                            <div className={styles.statusInlineRow}>
                              {!isDeleted ? (
                                <AgentSyncBadge
                                  status={res.agentSyncStatus}
                                  syncStage={res.syncStage}
                                  hasPreviousSyncedVersion={hasPreviousSynced}
                                />
                              ) : null}
                              {isArchived || isDeleted ? <StatusBadge status={res.status} /> : null}

                              {res.type === 'FILE' &&
                              res.agentSyncStatus === 'SYNC_PENDING_CONTRACT' &&
                              canMutateResources &&
                              !isDeleted &&
                              !isArchived ? (
                                <button
                                  type="button"
                                  className={styles.inlineActionLink}
                                  disabled={rowBusy}
                                  data-testid={`sync-file-btn-${res.id}`}
                                  onClick={() => void handleSyncFileResource(res)}
                                >
                                  {rowBusy ? '同步中…' : '立即同步'}
                                </button>
                              ) : null}

                              {isFailed && res.type === 'FILE' && canMutateResources && !isDeleted && !isArchived ? (
                                <button
                                  type="button"
                                  className={styles.inlineActionLink}
                                  disabled={rowBusy}
                                  data-testid={`sync-file-btn-${res.id}`}
                                  onClick={() => void handleSyncFileResource(res)}
                                >
                                  {rowBusy ? '同步中…' : '重试同步'}
                                </button>
                              ) : null}

                              {isFailed && res.type === 'GIT_REPOSITORY' && canMutateResources && !isDeleted && !isArchived ? (
                                <button
                                  type="button"
                                  className={styles.inlineActionLink}
                                  disabled={rowBusy}
                                  data-testid={`refresh-git-btn-${res.id}`}
                                  onClick={() => void handleRefreshGitResource(res)}
                                >
                                  {rowBusy ? '同步中…' : '重新同步'}
                                </button>
                              ) : null}

                              {isFailed && isImportedWeb && canMutateResources && !isDeleted && !isArchived ? (
                                <button
                                  type="button"
                                  className={styles.inlineActionLink}
                                  disabled={rowBusy}
                                  data-testid={`reimport-web-btn-${res.id}`}
                                  onClick={() => void handleReimportWebResource(res)}
                                >
                                  {rowBusy ? '导入中…' : '重新导入'}
                                </button>
                              ) : null}

                              {isBookmark && canMutateResources && !isDeleted && !isArchived ? (
                                <button
                                  type="button"
                                  className={styles.inlineActionLink}
                                  disabled={rowBusy}
                                  data-testid={`convert-bookmark-btn-${res.id}`}
                                  onClick={() => void handleReimportWebResource(res)}
                                >
                                  {rowBusy ? '导入中…' : '导入正文'}
                                </button>
                              ) : null}
                            </div>

                            {isFailed ? (
                              <p
                                className={styles.errorSnippet}
                                data-testid={`resource-error-${res.id}`}
                              >
                                {res.lastSyncError || '建立索引失败，请检查内容后重试。'}
                              </p>
                            ) : res.agentSyncStatus === 'SYNC_PENDING' && !isArchived && !isDeleted ? (
                              <p className={styles.hint} data-testid={`resource-sync-stage-hint-${res.id}`}>
                                {res.syncStage === 'QUEUED'
                                  ? '排队等待处理，前序任务完成后自动开始索引'
                                  : '正在索引，完成后自动更新状态'}
                              </p>
                            ) : res.agentSyncStatus === 'SYNC_PENDING_CONTRACT' && !isArchived && !isDeleted ? (
                              <p className={styles.hint} data-testid={`resource-legacy-hint-${res.id}`}>
                                旧版上传，点击「立即同步」可补建索引
                              </p>
                            ) : null}
                          </div>
                        </td>

                        <td>
                          {res.latestVersion ? (
                            <span className={styles.versionPill}>
                              v{res.latestVersion.versionNo}
                            </span>
                          ) : res.sourceMetadata?.latestCommitSha ? (
                            <span
                              className={styles.versionPill}
                              title={res.sourceMetadata.latestCommitSha}
                            >
                              @{shortSha(res.sourceMetadata.latestCommitSha, 7)}
                            </span>
                          ) : (
                            <span className={styles.hint}>—</span>
                          )}
                        </td>

                        <td
                          title={res.updatedAt}
                          style={{ color: 'var(--color-text-muted)', fontSize: '0.84rem', whiteSpace: 'nowrap' }}
                        >
                          {formatFriendlyTime(res.updatedAt)}
                        </td>

                        <td style={{ textAlign: 'right' }}>
                          <ActionMenu
                            label={`更多操作：${res.displayName}`}
                            items={rowMenuItems}
                            triggerTestId={`resource-row-menu-${res.id}`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {effectiveResources.data.total > effectiveResources.data.pageSize ? (
              <Pagination
                page={effectiveResources.data.page}
                pageSize={effectiveResources.data.pageSize}
                total={effectiveResources.data.total}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
                ariaLabel="资料列表分页"
              />
            ) : null}
          </>
        ) : null}
      </section>

      <TechnicalDetails
        title="技术详情"
        testId="kb-technical-details"
        items={[
          { label: '知识库 ID', value: kb.id },
          { label: '所属空间 ID', value: space.id },
          { label: '状态码', value: kb.status, copyable: false },
          { label: '创建时间', value: kb.createdAt, copyable: false },
          { label: '更新时间', value: kb.updatedAt, copyable: false },
        ]}
      />

      {/* Upload File Modal */}
      <Modal
        open={uploadModalOpen}
        title={uploadResourceId ? '重新上传 / 追加新版本' : '上传文件'}
        onClose={() => {
          if (!uploading) {
            setUploadModalOpen(false);
          }
        }}
        testId="upload-file-modal"
      >
        <div className={styles.noticeInfo} role="note" data-testid="upload-constraints-banner">
          支持 PDF、DOCX、Markdown、TXT、HTML、ZIP、Python 文件（单文件上限 100 MiB）。上传完成后会自动建立索引，状态变为「可以提问」后即可在会话中检索。
        </div>

        {uploadModalError ? (
          <ErrorAlert
            error={uploadModalError}
            extraAction={
              uploadModalError.code === 'CONFLICT' ? (
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setUploadIdempotencyKey(generateIdempotencyKey());
                    setUploadModalError(null);
                  }}
                >
                  重试上传
                </button>
              ) : undefined
            }
          />
        ) : null}

        <form className={styles.form} onSubmit={handleUploadFile}>
          <div className={styles.field}>
            <label htmlFor="upload-file-input" className={styles.label}>
              选择文件
            </label>
            <input
              ref={fileInputRef}
              id="upload-file-input"
              name="file"
              type="file"
              required
              accept={ALLOWED_UPLOAD_EXTENSIONS.join(',')}
              className={styles.input}
              disabled={!canMutateResources || uploading}
              onChange={(e) => {
                setUploadModalError(null);
                setSelectedFile(e.target.files?.[0] ?? null);
              }}
            />
            {selectedFile ? (
              <p className={styles.hint} data-testid="selected-file-preview">
                已选择：<strong>{selectedFile.name}</strong>（{formatBytes(selectedFile.size)}）
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="upload-display-name" className={styles.label}>
              展示名称（可选，默认使用文件名）
            </label>
            <input
              id="upload-display-name"
              name="displayName"
              type="text"
              maxLength={200}
              className={styles.input}
              placeholder="例如：计网笔记.pdf"
              value={uploadDisplayName}
              disabled={!canMutateResources || uploading}
              onChange={(e) => setUploadDisplayName(e.target.value)}
            />
          </div>

          {(effectiveResources.data?.items ?? []).some(
            (r) => r.type === 'FILE' && r.status === 'STORED'
          ) ? (
            <div className={styles.field}>
              <label htmlFor="upload-target-resource-id" className={styles.label}>
                上传方式
              </label>
              <select
                id="upload-target-resource-id"
                name="resourceId"
                className={styles.select}
                value={uploadResourceId}
                disabled={!canMutateResources || uploading}
                onChange={(e) => setUploadResourceId(e.target.value)}
              >
                <option value="">作为新资料上传</option>
                {(effectiveResources.data?.items ?? [])
                  .filter((r) => r.type === 'FILE' && r.status === 'STORED')
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      追加新版本到：{r.displayName}（当前 v{r.latestVersion?.versionNo ?? 1}）
                    </option>
                  ))}
              </select>
            </div>
          ) : null}

          <details className={styles.advancedOptions}>
            <summary className={styles.linkBtn}>高级选项</summary>
            <div className={styles.advancedBody}>
              <div className={styles.field}>
                <label htmlFor="upload-source-revision" className={styles.label}>
                  版本备注（可选）
                </label>
                <input
                  id="upload-source-revision"
                  name="sourceRevision"
                  type="text"
                  maxLength={128}
                  className={styles.input}
                  placeholder="例如：2026 年修订版"
                  value={uploadSourceRevision}
                  disabled={!canMutateResources || uploading}
                  onChange={(e) => setUploadSourceRevision(e.target.value)}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="upload-idempotency-key" className={styles.label}>
                  请求幂等键（Idempotency-Key）
                </label>
                <div className={styles.inlineInputRow}>
                  <input
                    id="upload-idempotency-key"
                    name="idempotencyKey"
                    type="text"
                    maxLength={128}
                    className={`${styles.input} ${styles.mono}`}
                    value={uploadIdempotencyKey}
                    disabled={!canMutateResources || uploading}
                    onChange={(e) => setUploadIdempotencyKey(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    disabled={!canMutateResources || uploading}
                    onClick={() => setUploadIdempotencyKey(generateIdempotencyKey())}
                  >
                    重新生成
                  </button>
                </div>
              </div>
            </div>
          </details>

          {uploading || uploadProgress ? (
            <div
              className={styles.liveProgressBox}
              role="status"
              aria-live="polite"
              data-testid="upload-transfer-status"
            >
              <span>
                {uploadProgress && uploadProgress.percent !== null
                  ? `上传中 · ${uploadProgress.percent}%（${formatBytes(uploadProgress.loadedBytes)} / ${formatBytes(uploadProgress.totalBytes)}）`
                  : '正在上传文件...'}
              </span>
            </div>
          ) : null}

          <div className={styles.rowActions} style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={uploading}
              onClick={() => setUploadModalOpen(false)}
            >
              取消
            </button>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canMutateResources || uploading || !selectedFile}
            >
              {uploading ? '上传中...' : '开始上传'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Import Git Repo / Web Page Modal */}
      <Modal
        open={registerModalOpen}
        title="添加网页或代码仓库"
        onClose={() => {
          if (!registering) {
            setRegisterModalOpen(false);
          }
        }}
        testId="register-source-modal"
      >
        {registerModalError ? (
          <ErrorAlert
            error={registerModalError}
            extraAction={
              regType === 'WEB_IMPORT' ? (
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setRegType('WEB_PAGE');
                    setRegisterModalError(null);
                    setRegIdempotencyKey(generateIdempotencyKey());
                  }}
                >
                  改为仅保存链接
                </button>
              ) : registerModalError.code === 'CONFLICT' ? (
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setRegIdempotencyKey(generateIdempotencyKey());
                    setRegisterModalError(null);
                  }}
                >
                  重试提交
                </button>
              ) : undefined
            }
          />
        ) : null}

        <form className={styles.form} onSubmit={handleRegisterResource}>
          <div className={styles.field}>
            <label htmlFor="register-resource-type" className={styles.label}>
              导入类型
            </label>
            <select
              id="register-resource-type"
              name="type"
              className={styles.select}
              value={regType}
              disabled={!canMutateResources || registering}
              onChange={(e) => {
                setRegType(e.target.value as RegisterableResourceType | 'WEB_IMPORT');
                setRegisterModalError(null);
              }}
            >
              <option value="GIT_REPOSITORY">公开 GitHub 仓库</option>
              <option value="WEB_IMPORT">导入网页正文</option>
              <option value="WEB_PAGE">仅保存链接</option>
            </select>
          </div>

          <div className={styles.field}>
            <label htmlFor="register-display-name" className={styles.label}>
              {regType === 'WEB_IMPORT' ? '资料名称（可选，默认使用网页标题）' : '资料名称'}
            </label>
            <input
              id="register-display-name"
              name="displayName"
              type="text"
              required={regType !== 'WEB_IMPORT'}
              minLength={1}
              maxLength={200}
              className={styles.input}
              placeholder={regType !== 'GIT_REPOSITORY' ? '例如：架构设计说明页' : '例如：octocat/Hello-World'}
              value={regDisplayName}
              disabled={!canMutateResources || registering}
              onChange={(e) => {
                setRegDisplayName(e.target.value);
                setRegisterModalError(null);
              }}
            />
            <p className={styles.hint}>
              {regType === 'GIT_REPOSITORY'
                ? '支持普通名称或安全的 owner/repo 格式（如 octocat/Hello-World），不能包含反斜杠、盘符、.. 或多级路径。'
                : '不能包含反斜杠、盘符、.. 或多级路径。'}
            </p>
          </div>

          {regType !== 'GIT_REPOSITORY' ? (
            <div className={styles.field}>
              <label htmlFor="register-web-url" className={styles.label}>
                网页地址
              </label>
              <input
                id="register-web-url"
                name="url"
                type="url"
                required
                className={styles.input}
                placeholder="https://example.org/docs"
                value={regWebUrl}
                disabled={!canMutateResources || registering}
                onChange={(e) => setRegWebUrl(e.target.value)}
              />
              <p className={styles.hint}>
                {regType === 'WEB_IMPORT'
                  ? '导入这个公开网页的正文，索引完成后可以提问。'
                  : '保留网址供日后打开，网页正文不会参与问答。'}
              </p>
            </div>
          ) : (
            <>
              <div className={styles.field}>
                <label htmlFor="register-repo-url" className={styles.label}>
                  仓库地址（请勿在地址中附带密码或 Token）
                </label>
                <input
                  id="register-repo-url"
                  name="repositoryUrl"
                  type="url"
                  required
                  className={styles.input}
                  placeholder="https://github.com/owner/repo"
                  value={regRepoUrl}
                  disabled={!canMutateResources || registering}
                  onChange={(e) => setRegRepoUrl(e.target.value)}
                />
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.field}>
                  <label htmlFor="register-repo-ref-kind" className={styles.label}>
                    跟踪方式
                  </label>
                  <select
                    id="register-repo-ref-kind"
                    name="refKind"
                    className={styles.select}
                    value={regRefKind}
                    disabled={!canMutateResources || registering}
                    onChange={(e) => setRegRefKind(e.target.value as GitRefKind)}
                  >
                    <option value="branch">分支（Branch）</option>
                    <option value="tag">标签（Tag）</option>
                    <option value="commit">指定提交（Commit）</option>
                  </select>
                </div>

                <div className={styles.field}>
                  <label htmlFor="register-repo-ref-name" className={styles.label}>
                    分支 / 标签 / Commit（留空默认主分支）
                  </label>
                  <input
                    id="register-repo-ref-name"
                    name="refName"
                    type="text"
                    maxLength={256}
                    className={styles.input}
                    placeholder={
                      regRefKind === 'branch'
                        ? '例如：main'
                        : regRefKind === 'tag'
                          ? '例如：2.2.0'
                          : '例如：49d263f'
                    }
                    value={regRefName}
                    disabled={!canMutateResources || registering}
                    onChange={(e) => setRegRefName(e.target.value)}
                  />
                </div>
              </div>

            </>
          )}

          <details className={styles.advancedOptions}>
            <summary className={styles.linkBtn}>高级选项</summary>
            <div className={styles.advancedBody}>
              <div className={styles.field}>
                <label htmlFor="register-idempotency-key" className={styles.label}>
                  请求幂等键（Idempotency-Key）
                </label>
                <div className={styles.inlineInputRow}>
                  <input
                    id="register-idempotency-key"
                    name="idempotencyKey"
                    type="text"
                    maxLength={128}
                    className={`${styles.input} ${styles.mono}`}
                    value={regIdempotencyKey}
                    disabled={!canMutateResources || registering}
                    onChange={(e) => setRegIdempotencyKey(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    disabled={!canMutateResources || registering}
                    onClick={() => setRegIdempotencyKey(generateIdempotencyKey())}
                  >
                    重新生成
                  </button>
                </div>
              </div>
            </div>
          </details>

          <div className={styles.rowActions} style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={registering}
              onClick={() => setRegisterModalOpen(false)}
            >
              取消
            </button>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canMutateResources || registering}
            >
              {registering ? '正在处理…' : regType === 'WEB_PAGE' ? '保存链接' : '导入并建立索引'}
            </button>
          </div>
        </form>
      </Modal>

      {/* KB Settings Modal */}
      <Modal
        open={settingsModalOpen}
        title="知识库设置"
        onClose={() => {
          if (!savingKb) {
            setSettingsModalOpen(false);
          }
        }}
        testId="kb-settings-modal"
      >
        <form className={styles.form} onSubmit={handleUpdateKb}>
          <div className={styles.field}>
            <label htmlFor="edit-kb-name" className={styles.label}>
              知识库名称
            </label>
            <input
              id="edit-kb-name"
              type="text"
              required
              minLength={1}
              maxLength={120}
              className={styles.input}
              value={editKbName}
              disabled={!canEditKb || savingKb}
              onChange={(e) => setEditKbName(e.target.value)}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="edit-kb-description" className={styles.label}>
              知识库简介
            </label>
            <textarea
              id="edit-kb-description"
              rows={3}
              maxLength={1000}
              className={styles.input}
              placeholder="简要说明此知识库存放哪些资料..."
              value={editKbDesc}
              disabled={!canEditKb || savingKb}
              onChange={(e) => setEditKbDesc(e.target.value)}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="edit-kb-status" className={styles.label}>
              知识库状态
            </label>
            <select
              id="edit-kb-status"
              className={styles.select}
              value={editKbStatus}
              disabled={!canEditKb || savingKb}
              onChange={(e) => setEditKbStatus(e.target.value as KnowledgeBaseStatus)}
            >
              <option value="ACTIVE">使用中</option>
              <option value="ARCHIVED">已归档（只读，不参与提问）</option>
            </select>
          </div>

          <div className={styles.rowActions} style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={savingKb}
              onClick={() => setSettingsModalOpen(false)}
            >
              取消
            </button>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canEditKb || savingKb}
            >
              {savingKb ? '保存中...' : '保存设置'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
