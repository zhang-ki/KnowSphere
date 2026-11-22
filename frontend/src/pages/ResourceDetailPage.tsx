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
  Resource,
  ResourcePatchStatus,
  ResourceVersionListResponse,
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
import { canWriteSpaceContent, useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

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

  const [headReloadTick, setHeadReloadTick] = useState(0);
  const [headRefreshTick, setHeadRefreshTick] = useState(0);
  const [versionsReloadTick, setVersionsReloadTick] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Edit displayName / status / softDelete state
  const [editDisplayName, setEditDisplayName] = useState('');
  const [mutating, setMutating] = useState(false);

  // Append new version upload state (for FILE resources)
  const [appendFile, setAppendFile] = useState<File | null>(null);
  const [appendSourceRevision, setAppendSourceRevision] = useState('');
  const [appendIdempotencyKey, setAppendIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadTransferProgress | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    setPage(1);
    setAppendFile(null);
    setAppendSourceRevision('');
    setUploadProgress(null);
  }, [spaceId, knowledgeBaseId, resourceId, persona]);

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
        if (kb.spaceId !== space.id || resource.spaceId !== space.id || resource.knowledgeBaseId !== kb.id) {
          setHeadState({
            key: keySnapshot,
            status: 'error',
            space: null,
            kb: null,
            resource: null,
            error: new PlatformApiError(404, {
              code: 'NOT_FOUND',
              message: '请求的资源不属于当前空间或知识库上下文',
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

  const scopedError = actionError && actionError.key === headKey ? actionError.error : null;
  const scopedNotice = actionNotice && actionNotice.key === headKey ? actionNotice.text : null;

  const handleRenameResource = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (mutating) {
        return;
      }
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
          text: `已更新资源展示名称为「${updated.displayName}」`,
        });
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
              ? `资源「${updated.displayName}」已归档（status: ARCHIVED，archivedAt: ${updated.archivedAt ?? '已记录'}）`
              : `资源「${updated.displayName}」已恢复活跃状态（status: ${updated.status}）`,
        });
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
        text: `已执行平台侧逻辑删除：「${deleted.displayName}」（status: ${deleted.status}，deletedAt: ${deleted.deletedAt ?? '已记录'}）`,
      });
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
          text: `已为「${updated.displayName}」追加新版本 v${updated.latestVersion?.versionNo ?? ''}（文件：${updated.latestVersion?.fileName ?? ''}）`,
        });
        setAppendFile(null);
        setAppendSourceRevision('');
        setAppendIdempotencyKey(generateIdempotencyKey());
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        setHeadRefreshTick((t) => t + 1);
        setVersionsReloadTick((t) => t + 1);
      } catch (err) {
        if (!isAbortError(err) && currentHeadKeyRef.current === keySnapshot) {
          setActionError({ key: keySnapshot, error: toPlatformApiError(err) });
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

  if (effectiveHead.status === 'loading') {
    return <LoadingSkeleton label="正在加载资源详情与历史版本..." rows={3} />;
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
            返回知识库资源列表
          </Link>
          <Link to={`/spaces/${spaceId}`} className={styles.btnSecondary}>
            返回当前空间
          </Link>
        </div>
      </div>
    );
  }

  const space = effectiveHead.space;
  const kb = effectiveHead.kb;
  const resource = effectiveHead.resource;
  if (!space || !kb || !resource) {
    return <EmptyState title="未找到资源" description="目标资源不存在或无权查看。" />;
  }

  const canWrite = canWriteSpaceContent(space.role);
  const isDeleted = resource.status === 'DELETED';
  const isArchived = resource.status === 'ARCHIVED';
  const isKbArchived = kb.status === 'ARCHIVED';
  const canAppendVersion =
    canWrite && resource.type === 'FILE' && !isDeleted && !isArchived && !isKbArchived;

  return (
    <div
      className={styles.page}
      data-testid={`resource-detail-${resource.id}`}
      data-space-id={space.id}
    >
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.itemTitleRow}>
            <h1 className={styles.pageTitle}>{resource.displayName}</h1>
            <ResourceTypeBadge type={resource.type} />
            <StatusBadge status={resource.status} />
            <AgentSyncBadge status={resource.agentSyncStatus} />
            <SpaceTypeBadge type={space.type} />
            <RoleBadge role={space.role} />
          </div>
          <p className={styles.pageSubtitle}>
            空间：<Link to={`/spaces/${space.id}`}>{space.name}</Link> · 知识库：
            <Link to={`/spaces/${space.id}/knowledge-bases/${kb.id}`}>{kb.name}</Link> · 资源 UUID:{' '}
            <code className={styles.mono}>{resource.id}</code>
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link
            to={`/spaces/${space.id}/knowledge-bases/${kb.id}`}
            className={styles.btnSecondary}
          >
            返回知识库资源列表
          </Link>
          <Link to={`/spaces/${space.id}`} className={styles.btnSecondary}>
            空间详情
          </Link>
        </div>
      </div>

      {!canWrite ? (
        <div
          className={styles.noticeWarning}
          role="status"
          data-testid="resource-detail-readonly-notice"
        >
          当前角色为 <strong>{space.role}</strong>（只读权限）。不可重命名、追加版本、归档或逻辑删除此资源。
        </div>
      ) : null}

      {isDeleted ? (
        <div className={styles.noticeWarning} role="status" data-testid="resource-deleted-banner">
          此资源已在 KnowSphere 平台侧执行<strong>逻辑删除（DELETED）</strong>，删除时间：
          <code>{resource.deletedAt ?? '—'}</code>。依据契约规则（<code>422 INVALID_STATE</code>
          ），已逻辑删除的资源不可再修改或上传新版本；KnowledgeWeaver 侧同步清理待 B08 外部契约冻结后实施。
        </div>
      ) : null}

      {scopedNotice ? (
        <div className={styles.noticeSuccess} role="status" data-testid="resource-detail-notice">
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
                  setAppendIdempotencyKey(generateIdempotencyKey());
                  setActionError(null);
                }}
              >
                生成新 Idempotency-Key
              </button>
            ) : undefined
          }
        />
      ) : null}

      <div className={styles.gridTwo}>
        <section className={styles.card} aria-labelledby="resource-meta-heading">
          <h2 id="resource-meta-heading" className={styles.cardTitle}>
            资源元数据与状态
          </h2>
          <dl className={styles.metaList}>
            <div className={styles.metaItem}>
              <dt>展示名称 (displayName)</dt>
              <dd>{resource.displayName}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>来源类型 (type)</dt>
              <dd>{resource.type}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>资源状态 (status)</dt>
              <dd>{resource.status}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>Agent 同步状态</dt>
              <dd>{resource.agentSyncStatus}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>创建者 UUID</dt>
              <dd className={styles.mono}>{resource.createdBy}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>创建时间</dt>
              <dd>{resource.createdAt}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>更新时间</dt>
              <dd>{resource.updatedAt}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>归档时间 (archivedAt)</dt>
              <dd>{resource.archivedAt ?? '未归档'}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>逻辑删除时间 (deletedAt)</dt>
              <dd>{resource.deletedAt ?? '未删除'}</dd>
            </div>
          </dl>

          {resource.sourceMetadata ? (
            <div className={styles.noticeInfo} data-testid="resource-source-metadata">
              <div>
                <strong>来源登记元数据（registrationMode: {resource.sourceMetadata.registrationMode}）</strong>
              </div>
              {resource.sourceMetadata.url ? (
                <div>
                  网页 URL: <code className={styles.mono}>{resource.sourceMetadata.url}</code>
                </div>
              ) : null}
              {resource.sourceMetadata.repositoryUrl ? (
                <div>
                  Git 仓库地址:{' '}
                  <code className={styles.mono}>{resource.sourceMetadata.repositoryUrl}</code>
                </div>
              ) : null}
              {resource.sourceMetadata.branch ? (
                <div>
                  分支 (branch): <code className={styles.mono}>{resource.sourceMetadata.branch}</code>
                </div>
              ) : null}
              {resource.sourceMetadata.revisionHint ? (
                <div>
                  版本提示 (revisionHint):{' '}
                  <code className={styles.mono}>{resource.sourceMetadata.revisionHint}</code>
                </div>
              ) : null}
              <div className={styles.hint}>
                平台仅登记上述公开来源元数据，不抓取网页正文、不执行 git clone、不存储访问凭据。
              </div>
            </div>
          ) : null}

          {resource.latestVersion ? (
            <div className={styles.noticeInfo} data-testid="resource-latest-version-summary">
              <div>
                <strong>当前最新版本（v{resource.latestVersion.versionNo}）受控存储摘要</strong>
              </div>
              <div>
                文件名：<strong>{resource.latestVersion.fileName ?? '—'}</strong> · 媒体类型：
                <code className={styles.mono}>{resource.latestVersion.mediaType ?? '—'}</code> · 大小：
                {formatBytes(resource.latestVersion.sizeBytes)}
              </div>
              <div>
                SHA-256 校验值：
                <code className={styles.mono}>
                  {resource.latestVersion.checksumSha256 ?? '—'}
                </code>
              </div>
              <div className={styles.hint}>
                受控安全边界：API 不暴露底层私有对象存储键（objectKey）或未经授权的公开下载 URL。
              </div>
            </div>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="resource-lifecycle-heading">
          <h2 id="resource-lifecycle-heading" className={styles.cardTitle}>
            资源名称修改、归档与平台侧逻辑删除
          </h2>

          <form className={styles.form} onSubmit={handleRenameResource}>
            <div className={styles.field}>
              <label htmlFor="resource-edit-display-name" className={styles.label}>
                修改资源展示名称 (displayName)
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
                  onChange={(e) => setEditDisplayName(e.target.value)}
                />
                <button
                  type="submit"
                  className={styles.btnSecondary}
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
            </div>
          </form>

          <div className={styles.itemActions}>
            {isArchived ? (
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={!canWrite || isDeleted || mutating}
                onClick={() =>
                  void handlePatchStatus(resource.type === 'FILE' ? 'STORED' : 'REGISTERED')
                }
              >
                恢复归档资源
              </button>
            ) : (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={!canWrite || isDeleted || mutating}
                onClick={() => void handlePatchStatus('ARCHIVED')}
              >
                归档此资源 (ARCHIVED)
              </button>
            )}

            <button
              type="button"
              className={styles.btnDanger}
              disabled={!canWrite || isDeleted || mutating}
              onClick={() => void handleSoftDelete()}
            >
              平台侧逻辑删除 (DELETE)
            </button>
          </div>

          <p className={styles.hint}>
            说明：<strong>归档（PATCH status=ARCHIVED）</strong>可随时恢复；
            <strong>逻辑删除（DELETE）</strong>将状态置为 <code>DELETED</code> 并记录待同步意图（不可逆）。
          </p>
        </section>
      </div>

      {resource.type === 'FILE' ? (
        <section className={styles.card} aria-labelledby="append-version-heading">
          <h2 id="append-version-heading" className={styles.cardTitle}>
            上传并追加新版本（生成递增 ResourceVersion）
          </h2>
          <p className={styles.hint}>
            允许扩展名：<code>{ALLOWED_UPLOAD_EXTENSIONS.join(', ')}</code> · 最大体积：
            <code>100 MiB ({MAX_UPLOAD_SIZE_BYTES.toLocaleString()} bytes)</code>（服务端返回为准）。已归档或已删除的资源禁止追加新版本（返回{' '}
            <code>422 INVALID_STATE</code>）。
          </p>

          <form className={styles.form} onSubmit={handleAppendFileVersion}>
            <div className={styles.gridTwo}>
              <div className={styles.field}>
                <label htmlFor="append-version-file" className={styles.label}>
                  新版本文件 (file)
                </label>
                <input
                  ref={fileInputRef}
                  id="append-version-file"
                  type="file"
                  required
                  accept={ALLOWED_UPLOAD_EXTENSIONS.join(',')}
                  className={styles.input}
                  disabled={!canAppendVersion || uploadingVersion}
                  onChange={(e) => setAppendFile(e.target.files?.[0] ?? null)}
                />
              </div>

              <div className={styles.field}>
                <label htmlFor="append-version-revision" className={styles.label}>
                  来源修订号（sourceRevision，可选）
                </label>
                <input
                  id="append-version-revision"
                  type="text"
                  maxLength={128}
                  className={`${styles.input} ${styles.mono}`}
                  placeholder="例如：rev-2026-12"
                  value={appendSourceRevision}
                  disabled={!canAppendVersion || uploadingVersion}
                  onChange={(e) => setAppendSourceRevision(e.target.value)}
                />
              </div>
            </div>

            {uploadingVersion || uploadProgress ? (
              <div className={styles.noticeInfo} role="status" aria-live="polite">
                {uploadProgress && uploadProgress.percent !== null ? (
                  <span>
                    可测字节传输进度：<strong>{uploadProgress.percent}%</strong>（仅代表平台上传传输，不代表知识解析进度）
                  </span>
                ) : (
                  <span>正在上传新版本文件...</span>
                )}
              </div>
            ) : null}

            <div>
              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={!canAppendVersion || uploadingVersion || !appendFile}
              >
                {uploadingVersion ? '正在上传新版本...' : '上传并追加新版本'}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className={styles.listStack} aria-labelledby="resource-versions-heading">
        <h2 id="resource-versions-heading" className={styles.cardTitle}>
          资源版本历史列表（ResourceVersion）
        </h2>

        {effectiveVersions.status === 'loading' ? (
          <LoadingSkeleton label="正在加载资源历史版本..." rows={2} />
        ) : effectiveVersions.status === 'error' && effectiveVersions.error ? (
          <ErrorAlert
            error={effectiveVersions.error}
            onRetry={() => setVersionsReloadTick((t) => t + 1)}
          />
        ) : effectiveVersions.data && effectiveVersions.data.items.length === 0 ? (
          <EmptyState
            title="暂无文件版本记录"
            description={
              resource.type === 'FILE'
                ? '该文件资源尚未生成版本记录。'
                : '网页与 Git 仓库资源采用 METADATA_ONLY 登记模式，无二进制文件版本记录。'
            }
          />
        ) : effectiveVersions.data ? (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table} aria-label="资源历史版本列表">
                <thead>
                  <tr>
                    <th scope="col">版本号 (versionNo)</th>
                    <th scope="col">文件名与媒体类型</th>
                    <th scope="col">文件大小 (sizeBytes)</th>
                    <th scope="col">SHA-256 校验值 (checksumSha256)</th>
                    <th scope="col">来源修订 (sourceRevision)</th>
                    <th scope="col">状态与创建时间</th>
                  </tr>
                </thead>
                <tbody>
                  {effectiveVersions.data.items.map((ver) => (
                    <tr key={ver.id} data-testid={`version-row-${ver.versionNo}`}>
                      <td>
                        <strong>v{ver.versionNo}</strong>
                        <div className={`${styles.hint} ${styles.mono}`}>{ver.id}</div>
                      </td>
                      <td>
                        <div>
                          <strong>{ver.fileName ?? '—'}</strong>
                        </div>
                        <div className={`${styles.hint} ${styles.mono}`}>
                          {ver.mediaType ?? '—'}
                        </div>
                      </td>
                      <td>{formatBytes(ver.sizeBytes)}</td>
                      <td>
                        <code className={styles.mono}>{ver.checksumSha256 ?? '—'}</code>
                      </td>
                      <td>
                        <code className={styles.mono}>{ver.sourceRevision ?? '—'}</code>
                      </td>
                      <td>
                        <div>
                          <StatusBadge status={ver.status} />
                        </div>
                        <div className={styles.hint}>{ver.createdAt}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              page={effectiveVersions.data.page}
              pageSize={effectiveVersions.data.pageSize}
              total={effectiveVersions.data.total}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              ariaLabel="资源版本历史分页"
            />
          </>
        ) : null}
      </section>
    </div>
  );
}
