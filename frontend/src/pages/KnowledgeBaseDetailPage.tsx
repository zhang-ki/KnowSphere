import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  generateIdempotencyKey,
  isAbortError,
  PlatformApiError,
  toPlatformApiError,
} from '../api/errors';
import { ALLOWED_UPLOAD_EXTENSIONS, MAX_UPLOAD_SIZE_BYTES } from '../api/mockServer';
import type { UploadTransferProgress } from '../api/platformApi';
import type {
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
import { Pagination } from '../components/Pagination';
import {
  AgentSyncBadge,
  ResourceTypeBadge,
  RoleBadge,
  SpaceTypeBadge,
  StatusBadge,
} from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import {
  canEditOrArchiveKnowledgeBase,
  canWriteSpaceContent,
  useAppContext,
} from '../context/AppContext';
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

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return '—';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB (${bytes} B)`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${bytes} B)`;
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

  // KnowledgeBase edit state
  const [editKbName, setEditKbName] = useState('');
  const [editKbDesc, setEditKbDesc] = useState('');
  const [editKbStatus, setEditKbStatus] = useState<KnowledgeBaseStatus>('ACTIVE');
  const [savingKb, setSavingKb] = useState(false);

  // Register WEB_PAGE / GIT_REPOSITORY form state
  const [regType, setRegType] = useState<RegisterableResourceType>('WEB_PAGE');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regWebUrl, setRegWebUrl] = useState('');
  const [regRepoUrl, setRegRepoUrl] = useState('');
  const [regBranch, setRegBranch] = useState('');
  const [regRevisionHint, setRegRevisionHint] = useState('');
  const [regIdempotencyKey, setRegIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [registering, setRegistering] = useState(false);

  // File upload form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadDisplayName, setUploadDisplayName] = useState('');
  const [uploadResourceId, setUploadResourceId] = useState('');
  const [uploadSourceRevision, setUploadSourceRevision] = useState('');
  const [uploadIdempotencyKey, setUploadIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadTransferProgress | null>(null);
  const [lastUploadedResource, setLastUploadedResource] = useState<{
    key: string;
    resource: Resource;
  } | null>(null);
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
    setUploadDisplayName('');
    setUploadResourceId('');
    setUploadSourceRevision('');
    setRegDisplayName('');
    setRegWebUrl('');
    setRegRepoUrl('');
    setRegBranch('');
    setRegRevisionHint('');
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
              message: '请求的知识库不属于当前空间上下文',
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

  const scopedError = actionError && actionError.key === headKey ? actionError.error : null;
  const scopedNotice = actionNotice && actionNotice.key === headKey ? actionNotice.text : null;
  const scopedUploadSummary =
    lastUploadedResource && lastUploadedResource.key === headKey
      ? lastUploadedResource.resource
      : null;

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
          text: `已更新知识库「${updated.name}」（状态：${updated.status}）`,
        });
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
      const keySnapshot = headKey;
      setRegistering(true);
      setActionError(null);
      setActionNotice(null);

      try {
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
                branch: regBranch.trim() || null,
                revisionHint: regRevisionHint.trim() || null,
              };

        const created = await api.registerResource(
          knowledgeBaseId,
          {
            type: regType,
            displayName: regDisplayName.trim(),
            source,
          },
          regIdempotencyKey.trim() || undefined
        );

        if (currentHeadKeyRef.current !== keySnapshot) {
          return;
        }
        setActionNotice({
          key: keySnapshot,
          text: `已登记 ${created.type === 'WEB_PAGE' ? '网页' : 'Git 仓库'}来源「${created.displayName}」（状态：${created.status}，仅保存元数据）`,
        });
        setRegDisplayName('');
        setRegWebUrl('');
        setRegRepoUrl('');
        setRegBranch('');
        setRegRevisionHint('');
        setRegIdempotencyKey(generateIdempotencyKey());
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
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
      regBranch,
      regRevisionHint,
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
      const keySnapshot = headKey;
      setUploading(true);
      setUploadProgress(null);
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
        setLastUploadedResource({ key: keySnapshot, resource: uploaded });
        setActionNotice({
          key: keySnapshot,
          text: `文件上传完成：「${uploaded.displayName}」已写入平台受控对象存储（版本 v${uploaded.latestVersion?.versionNo ?? 1}，状态：${uploaded.status}）`,
        });
        setSelectedFile(null);
        setUploadDisplayName('');
        setUploadResourceId('');
        setUploadSourceRevision('');
        setUploadIdempotencyKey(generateIdempotencyKey());
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        setResourcesReloadTick((t) => t + 1);
        setHeadRefreshTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
          setUploadProgress(null);
        }
      } finally {
        if (currentHeadKeyRef.current === keySnapshot) {
          setUploading(false);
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
              ? `已归档资源「${updated.displayName}」（status: ARCHIVED）`
              : `已恢复资源「${updated.displayName}」（status: ${updated.status}）`,
        });
        setResourcesReloadTick((t) => t + 1);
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
          text: `已执行平台侧逻辑删除：「${deleted.displayName}」（status: ${deleted.status}，deletedAt: ${deleted.deletedAt ?? '已记录'}）`,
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
    return <LoadingSkeleton label="正在加载知识库详情与资源列表..." rows={3} />;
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
            返回当前空间
          </Link>
          <Link to="/spaces" className={styles.btnSecondary}>
            所有空间列表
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

  const canWrite = canWriteSpaceContent(space.role);
  const canEditKb = canEditOrArchiveKnowledgeBase(space.role);
  const isKbArchived = kb.status === 'ARCHIVED';
  const canMutateResources = canWrite && !isKbArchived;

  return (
    <div
      className={styles.page}
      data-testid={`kb-detail-${kb.id}`}
      data-space-id={space.id}
    >
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{kb.name}</h1>
            <StatusBadge status={kb.status} />
            <SpaceTypeBadge type={space.type} />
            <RoleBadge role={space.role} />
          </div>
          <p className={styles.pageSubtitle}>
            所属空间：<Link to={`/spaces/${space.id}`}>{space.name}</Link> · 知识库 UUID:{' '}
            <code className={styles.mono}>{kb.id}</code> · 资源总数：<strong>{kb.resourceCount}</strong>
          </p>
          {kb.description ? <p className={styles.pageSubtitle}>{kb.description}</p> : null}
        </div>

        <div className={styles.headerActions}>
          <Link to={`/spaces/${space.id}`} className={styles.btnSecondary}>
            返回空间详情（{space.name}）
          </Link>
          <Link to={`/spaces/${space.id}/members`} className={styles.btnSecondary}>
            空间成员与角色
          </Link>
        </div>
      </div>

      {!canWrite ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="resource-permission-readonly-notice"
        >
          当前您在此空间的角色为 <strong>{space.role}</strong>（只读权限）。您可浏览知识库资源列表、版本历史与详情，但不可上传文件、登记网页/仓库或归档/删除资源（受服务端{' '}
          <code>403 FORBIDDEN</code> 保护）。
        </div>
      ) : null}

      {isKbArchived ? (
        <div className={styles.noticeWarning} role="status" data-testid="kb-archived-notice">
          当前知识库处于 <strong>ARCHIVED（已归档）</strong> 状态。依据平台业务规则（
          <code>422 INVALID_STATE</code>），已归档知识库禁止新增文件上传或来源登记；如需写入，请先在下方将知识库状态恢复为{' '}
          <code>ACTIVE</code>。
        </div>
      ) : null}

      {scopedNotice ? (
        <div className={styles.noticeSuccess} role="status" data-testid="resource-action-notice">
          {scopedNotice}
        </div>
      ) : null}

      {scopedError ? (
        <ErrorAlert
          error={scopedError}
          extraAction={
            scopedError.code === 'CONFLICT' ? (
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => {
                  setRegIdempotencyKey(generateIdempotencyKey());
                  setUploadIdempotencyKey(generateIdempotencyKey());
                  setActionError(null);
                }}
              >
                生成新 Idempotency-Key
              </button>
            ) : undefined
          }
        />
      ) : null}

      {scopedUploadSummary && scopedUploadSummary.latestVersion ? (
        <section
          className={styles.card}
          aria-labelledby="upload-summary-heading"
          data-testid="upload-success-summary"
        >
          <div className={styles.pageHeader}>
            <div className={styles.itemTitleRow}>
              <h2 id="upload-summary-heading" className={styles.cardTitle}>
                最近一次文件上传成功摘要
              </h2>
              <ResourceTypeBadge type={scopedUploadSummary.type} />
              <StatusBadge status={scopedUploadSummary.status} />
              <AgentSyncBadge status={scopedUploadSummary.agentSyncStatus} />
            </div>
            <Link
              to={`/spaces/${space.id}/knowledge-bases/${kb.id}/resources/${scopedUploadSummary.id}`}
              className={styles.btnSecondary}
            >
              查看资源版本历史详情
            </Link>
          </div>

          <div className={styles.noticeInfo} role="note">
            <strong>重要说明（边界提示）</strong>：文件上传完成（<code>status: STORED</code>）仅代表原始字节已安全写入 KnowSphere 平台私有对象存储并生成版本校验摘要，
            <strong>不代表</strong> KnowledgeWeaver 已完成文档解析、分块或索引（当前{' '}
            <code>agentSyncStatus: {scopedUploadSummary.agentSyncStatus}</code>，外部协议{' '}
            <code>NONE/TBD</code>）。平台不返回私有对象键（objectKey）或公开下载直链。
          </div>

          <dl className={styles.metaList}>
            <div className={styles.metaItem}>
              <dt>资源名称</dt>
              <dd>{scopedUploadSummary.displayName}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>资源 UUID</dt>
              <dd className={styles.mono}>{scopedUploadSummary.id}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>最新版本号</dt>
              <dd>v{scopedUploadSummary.latestVersion.versionNo}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>原始文件名</dt>
              <dd>{scopedUploadSummary.latestVersion.fileName ?? '—'}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>媒体类型 (mediaType)</dt>
              <dd className={styles.mono}>{scopedUploadSummary.latestVersion.mediaType ?? '—'}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>文件大小 (sizeBytes)</dt>
              <dd>{formatBytes(scopedUploadSummary.latestVersion.sizeBytes)}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>SHA-256 校验值 (checksumSha256)</dt>
              <dd className={styles.mono}>
                {scopedUploadSummary.latestVersion.checksumSha256 ?? '—'}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>来源修订标识 (sourceRevision)</dt>
              <dd className={styles.mono}>
                {scopedUploadSummary.latestVersion.sourceRevision ?? '无'}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      <section
        className={styles.filterBar}
        role="search"
        aria-label="资源目录筛选"
      >
        <div className={styles.field}>
          <label htmlFor="filter-resource-type" className={styles.label}>
            来源类型 (type)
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
            <option value="ALL">全部来源类型</option>
            <option value="FILE">FILE（受控上传文档）</option>
            <option value="WEB_PAGE">WEB_PAGE（公开网页登记）</option>
            <option value="GIT_REPOSITORY">GIT_REPOSITORY（Git 仓库登记）</option>
          </select>
        </div>

        <div className={styles.field}>
          <label htmlFor="filter-resource-status" className={styles.label}>
            资源状态 (status)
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
            <option value="ALL">全部活跃状态</option>
            <option value="STORED">STORED（已存储文件）</option>
            <option value="REGISTERED">REGISTERED（已登记元数据）</option>
            <option value="ARCHIVED">ARCHIVED（已归档）</option>
            <option value="DELETED">DELETED（已逻辑删除）</option>
          </select>
        </div>

        <div className={styles.field}>
          <label htmlFor="filter-resource-keyword" className={styles.label}>
            名称关键字 (q)
          </label>
          <input
            id="filter-resource-keyword"
            type="search"
            maxLength={120}
            className={styles.input}
            placeholder="按资源展示名称搜索..."
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="filter-include-archived" className={styles.label}>
            包含已归档资源
          </label>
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
            <span>显示 ARCHIVED 资源</span>
          </label>
        </div>
      </section>

      <section className={styles.listStack} aria-labelledby="resource-directory-heading">
        <div className={styles.pageHeader}>
          <h2 id="resource-directory-heading" className={styles.cardTitle}>
            资源目录列表
          </h2>
          <span className={styles.hint}>
            多元知识来源：文档文件（PDF / DOCX / Markdown / TXT / Python）、网页 URL 与 Git 仓库元数据。
          </span>
        </div>

        {effectiveResources.status === 'loading' ? (
          <LoadingSkeleton label="正在加载知识库资源列表..." rows={3} />
        ) : effectiveResources.status === 'error' && effectiveResources.error ? (
          <ErrorAlert
            error={effectiveResources.error}
            onRetry={() => setResourcesReloadTick((t) => t + 1)}
          />
        ) : effectiveResources.data && effectiveResources.data.items.length === 0 ? (
          <EmptyState
            title="当前知识库暂无匹配资源"
            description="可调整上方类型/状态筛选条件，或使用下方表单上传文档文件、登记公开网页与 Git 仓库来源元数据。"
          />
        ) : effectiveResources.data ? (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table} aria-label="知识库资源目录">
                <thead>
                  <tr>
                    <th scope="col">资源名称与标识</th>
                    <th scope="col">来源类型</th>
                    <th scope="col">状态与 Agent 同步</th>
                    <th scope="col">最新版本 / 来源元数据摘要</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {effectiveResources.data.items.map((res) => {
                    const isDeleted = res.status === 'DELETED';
                    const isArchived = res.status === 'ARCHIVED';
                    const rowBusy = mutatingResourceId === res.id;

                    return (
                      <tr key={res.id} data-testid={`resource-row-${res.id}`}>
                        <td>
                          <div>
                            <Link
                              to={`/spaces/${space.id}/knowledge-bases/${kb.id}/resources/${res.id}`}
                            >
                              <strong>{res.displayName}</strong>
                            </Link>
                          </div>
                          <div className={`${styles.hint} ${styles.mono}`}>{res.id}</div>
                          <div className={styles.hint}>更新于 {res.updatedAt}</div>
                        </td>
                        <td>
                          <ResourceTypeBadge type={res.type} />
                        </td>
                        <td>
                          <div className={styles.listStack} style={{ gap: 6 }}>
                            <div>
                              <StatusBadge status={res.status} />
                            </div>
                            <div>
                              <AgentSyncBadge status={res.agentSyncStatus} />
                            </div>
                          </div>
                        </td>
                        <td>
                          {res.latestVersion ? (
                            <div className={styles.listStack} style={{ gap: 2 }}>
                              <div>
                                <strong>v{res.latestVersion.versionNo}</strong> ·{' '}
                                {res.latestVersion.fileName ?? '未命名文件'}
                              </div>
                              <div className={styles.hint}>
                                {res.latestVersion.mediaType ?? '—'} ·{' '}
                                {formatBytes(res.latestVersion.sizeBytes)}
                              </div>
                              {res.latestVersion.checksumSha256 ? (
                                <div className={`${styles.hint} ${styles.mono}`}>
                                  SHA-256: {res.latestVersion.checksumSha256.slice(0, 16)}...
                                </div>
                              ) : null}
                            </div>
                          ) : res.sourceMetadata ? (
                            <div className={styles.listStack} style={{ gap: 2 }}>
                              <div className={styles.mono}>
                                {res.sourceMetadata.url ??
                                  res.sourceMetadata.repositoryUrl ??
                                  res.sourceUri ??
                                  '—'}
                              </div>
                              <div className={styles.hint}>
                                模式：{res.sourceMetadata.registrationMode}（不抓取/不 clone）
                                {res.sourceMetadata.branch
                                  ? ` · 分支：${res.sourceMetadata.branch}`
                                  : ''}
                                {res.sourceMetadata.revisionHint
                                  ? ` · 修订提示：${res.sourceMetadata.revisionHint}`
                                  : ''}
                              </div>
                            </div>
                          ) : (
                            <span className={styles.hint}>无版本或来源附加元数据</span>
                          )}
                        </td>
                        <td>
                          <div className={styles.rowActions}>
                            <Link
                              to={`/spaces/${space.id}/knowledge-bases/${kb.id}/resources/${res.id}`}
                              className={styles.btnSecondary}
                            >
                              详情与版本
                            </Link>

                            {!isDeleted ? (
                              isArchived ? (
                                <button
                                  type="button"
                                  className={styles.btnSecondary}
                                  disabled={!canWrite || rowBusy}
                                  onClick={() =>
                                    void handlePatchResourceStatus(
                                      res,
                                      res.type === 'FILE' ? 'STORED' : 'REGISTERED'
                                    )
                                  }
                                >
                                  恢复资源
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className={styles.btnSecondary}
                                  disabled={!canWrite || rowBusy}
                                  onClick={() => void handlePatchResourceStatus(res, 'ARCHIVED')}
                                >
                                  归档资源
                                </button>
                              )
                            ) : null}

                            {!isDeleted ? (
                              <button
                                type="button"
                                className={styles.btnDanger}
                                disabled={!canWrite || rowBusy}
                                onClick={() => void handleSoftDeleteResource(res)}
                              >
                                逻辑删除
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <Pagination
              page={effectiveResources.data.page}
              pageSize={effectiveResources.data.pageSize}
              total={effectiveResources.data.total}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              ariaLabel="资源目录列表分页"
            />
          </>
        ) : null}
      </section>

      <div className={styles.gridTwo}>
        <section className={styles.card} aria-labelledby="upload-file-heading">
          <h2 id="upload-file-heading" className={styles.cardTitle}>
            受控文件上传（FILE 资源 / 追加新版本）
          </h2>

          <div className={styles.noticeInfo} role="note" data-testid="upload-constraints-banner">
            <div>
              <strong>允许的文件扩展名白名单</strong>：<code>{ALLOWED_UPLOAD_EXTENSIONS.join(', ')}</code>
              （PDF、DOCX、Markdown、纯文本、Python 源码）
            </div>
            <div>
              <strong>平台单文件体积上限</strong>：<code>100 MiB</code>（
              <code>{MAX_UPLOAD_SIZE_BYTES.toLocaleString()} bytes</code>），以服务端校验返回为准（超限返回{' '}
              <code>413 PAYLOAD_TOO_LARGE</code>，不支持类型返回{' '}
              <code>415 UNSUPPORTED_MEDIA_TYPE</code>）。
            </div>
            <div>
              <strong>传输进度说明</strong>：下方进度仅在浏览器存在真实可测的字节传输状态时展示，仅代表平台上传传输，不代表 KnowledgeWeaver 解析或索引进度。
            </div>
          </div>

          <form className={styles.form} onSubmit={handleUploadFile}>
            <div className={styles.field}>
              <label htmlFor="upload-file-input" className={styles.label}>
                选择上传文件 (file)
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
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                }}
              />
              {selectedFile ? (
                <p className={styles.hint} data-testid="selected-file-preview">
                  已选文件：<strong>{selectedFile.name}</strong>（{formatBytes(selectedFile.size)}）
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="upload-display-name" className={styles.label}>
                资源展示名称（displayName，可选，默认取文件名）
              </label>
              <input
                id="upload-display-name"
                name="displayName"
                type="text"
                maxLength={200}
                className={styles.input}
                placeholder="例如：2026 市场研究报告"
                value={uploadDisplayName}
                disabled={!canMutateResources || uploading}
                onChange={(e) => setUploadDisplayName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="upload-target-resource-id" className={styles.label}>
                追加到既有 FILE 资源（resourceId，可选，留空则新建资源）
              </label>
              <select
                id="upload-target-resource-id"
                name="resourceId"
                className={styles.select}
                value={uploadResourceId}
                disabled={!canMutateResources || uploading}
                onChange={(e) => setUploadResourceId(e.target.value)}
              >
                <option value="">新建独立 FILE 资源（versionNo = 1）</option>
                {(effectiveResources.data?.items ?? [])
                  .filter((r) => r.type === 'FILE' && r.status === 'STORED')
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      追加新版本至：{r.displayName} (当前 v{r.latestVersion?.versionNo ?? 1} · {r.id})
                    </option>
                  ))}
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="upload-source-revision" className={styles.label}>
                来源版本/修订标识（sourceRevision，可选）
              </label>
              <input
                id="upload-source-revision"
                name="sourceRevision"
                type="text"
                maxLength={128}
                className={`${styles.input} ${styles.mono}`}
                placeholder="例如：rev-2026-11 或 commit/tag 标记"
                value={uploadSourceRevision}
                disabled={!canMutateResources || uploading}
                onChange={(e) => setUploadSourceRevision(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="upload-idempotency-key" className={styles.label}>
                上传 Idempotency-Key（幂等键）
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
                  生成新 Key
                </button>
              </div>
            </div>

            {uploading || uploadProgress ? (
              <div
                className={styles.noticeInfo}
                role="status"
                aria-live="polite"
                data-testid="upload-transfer-status"
              >
                {uploadProgress && uploadProgress.percent !== null ? (
                  <span>
                    可测字节传输进度：<strong>{uploadProgress.percent}%</strong>（
                    {formatBytes(uploadProgress.loadedBytes)} /{' '}
                    {formatBytes(uploadProgress.totalBytes)}）— 仅代表文件上传传输，不代表知识解析进度。
                  </span>
                ) : (
                  <span>正在传输文件至平台受控对象存储（未提供虚构百分比进度）...</span>
                )}
              </div>
            ) : null}

            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canMutateResources || uploading || !selectedFile}
            >
              {uploading ? '正在上传...' : '上传文件并记录版本'}
            </button>
          </form>
        </section>

        <section className={styles.card} aria-labelledby="register-source-heading">
          <h2 id="register-source-heading" className={styles.cardTitle}>
            登记网页或 Git 仓库来源元数据（METADATA_ONLY）
          </h2>

          <div className={styles.noticeInfo} role="note">
            <strong>元数据登记边界</strong>：平台仅记录网页 URL 或 Git 仓库地址、分支与版本提示（
            <code>registrationMode: METADATA_ONLY</code>），<strong>不抓取网页、不执行 git clone、不托管私有仓库密码/Token/SSH 私钥</strong>。严禁在 URL 中内嵌凭据。
          </div>

          <form className={styles.form} onSubmit={handleRegisterResource}>
            <div className={styles.field}>
              <label htmlFor="register-resource-type" className={styles.label}>
                登记来源类型 (type)
              </label>
              <select
                id="register-resource-type"
                name="type"
                className={styles.select}
                value={regType}
                disabled={!canMutateResources || registering}
                onChange={(e) => setRegType(e.target.value as RegisterableResourceType)}
              >
                <option value="WEB_PAGE">WEB_PAGE（公开参考网页 URL）</option>
                <option value="GIT_REPOSITORY">GIT_REPOSITORY（代码或文档 Git 仓库）</option>
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="register-display-name" className={styles.label}>
                资源展示名称 (displayName)
              </label>
              <input
                id="register-display-name"
                name="displayName"
                type="text"
                required
                minLength={1}
                maxLength={200}
                className={styles.input}
                placeholder={
                  regType === 'WEB_PAGE'
                    ? '例如：行业报告（公开网页登记）'
                    : '例如：示例参考代码仓库（仅元数据登记）'
                }
                value={regDisplayName}
                disabled={!canMutateResources || registering}
                onChange={(e) => setRegDisplayName(e.target.value)}
              />
            </div>

            {regType === 'WEB_PAGE' ? (
              <div className={styles.field}>
                <label htmlFor="register-web-url" className={styles.label}>
                  网页 URL (source.url)
                </label>
                <input
                  id="register-web-url"
                  name="url"
                  type="url"
                  required
                  className={`${styles.input} ${styles.mono}`}
                  placeholder="https://example.org/report-2026"
                  value={regWebUrl}
                  disabled={!canMutateResources || registering}
                  onChange={(e) => setRegWebUrl(e.target.value)}
                />
              </div>
            ) : (
              <>
                <div className={styles.field}>
                  <label htmlFor="register-repo-url" className={styles.label}>
                    Git 仓库地址 (source.repositoryUrl)
                  </label>
                  <input
                    id="register-repo-url"
                    name="repositoryUrl"
                    type="url"
                    required
                    className={`${styles.input} ${styles.mono}`}
                    placeholder="https://example.org/org/reference-repo.git"
                    value={regRepoUrl}
                    disabled={!canMutateResources || registering}
                    onChange={(e) => setRegRepoUrl(e.target.value)}
                  />
                </div>

                <div className={styles.field}>
                  <label htmlFor="register-repo-branch" className={styles.label}>
                    分支名称（source.branch，可选）
                  </label>
                  <input
                    id="register-repo-branch"
                    name="branch"
                    type="text"
                    maxLength={128}
                    className={`${styles.input} ${styles.mono}`}
                    placeholder="例如：main"
                    value={regBranch}
                    disabled={!canMutateResources || registering}
                    onChange={(e) => setRegBranch(e.target.value)}
                  />
                </div>

                <div className={styles.field}>
                  <label htmlFor="register-repo-revision" className={styles.label}>
                    版本/Tag/Commit 提示（source.revisionHint，可选）
                  </label>
                  <input
                    id="register-repo-revision"
                    name="revisionHint"
                    type="text"
                    maxLength={128}
                    className={`${styles.input} ${styles.mono}`}
                    placeholder="例如：v1.2.0"
                    value={regRevisionHint}
                    disabled={!canMutateResources || registering}
                    onChange={(e) => setRegRevisionHint(e.target.value)}
                  />
                </div>
              </>
            )}

            <div className={styles.field}>
              <label htmlFor="register-idempotency-key" className={styles.label}>
                登记 Idempotency-Key（幂等键）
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
                  生成新 Key
                </button>
              </div>
            </div>

            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!canMutateResources || registering}
            >
              {registering ? '登记中...' : '登记来源元数据'}
            </button>
          </form>
        </section>
      </div>

      <section className={styles.card} aria-labelledby="kb-settings-heading">
        <h2 id="kb-settings-heading" className={styles.cardTitle}>
          知识库元数据与归档状态维护
        </h2>
        <form className={styles.form} onSubmit={handleUpdateKb}>
          <div className={styles.gridTwo}>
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
              <label htmlFor="edit-kb-status" className={styles.label}>
                知识库状态 (status)
              </label>
              <select
                id="edit-kb-status"
                className={styles.select}
                value={editKbStatus}
                disabled={!canEditKb || savingKb}
                onChange={(e) => setEditKbStatus(e.target.value as KnowledgeBaseStatus)}
              >
                <option value="ACTIVE">ACTIVE（活跃）</option>
                <option value="ARCHIVED">ARCHIVED（归档只读）</option>
              </select>
            </div>
          </div>

          <div className={styles.field}>
            <label htmlFor="edit-kb-description" className={styles.label}>
              知识库说明
            </label>
            <textarea
              id="edit-kb-description"
              rows={2}
              maxLength={2000}
              className={styles.input}
              value={editKbDesc}
              disabled={!canEditKb || savingKb}
              onChange={(e) => setEditKbDesc(e.target.value)}
            />
          </div>

          <div>
            <button
              type="submit"
              className={styles.btnSecondary}
              disabled={!canEditKb || savingKb}
            >
              {savingKb ? '保存中...' : '保存知识库设置'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
