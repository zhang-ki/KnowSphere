import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type { ListResourceRevisionsParams } from '../api/platformApi';
import type {
  DiffDetailLevel,
  ResourceType,
  ResourceVersionDiffRequest,
  ResourceVersionDiffResponse,
  SourceRevisionItem,
  SourceRevisionListResponse,
} from '../api/types';
import { EmptyState, ErrorAlert, LoadingSkeleton } from './StatusFeedback';
import pageStyles from '../pages/Pages.module.css';
import { formatFriendlyTime, shortSha } from '../utils/format';
import styles from './SourceEvolutionPanel.module.css';

export interface SourceEvolutionPanelProps {
  resourceId: string;
  resourceType: ResourceType;
  refreshTick: number;
  isInitialSyncPending?: boolean;
  loadRevisions: (
    params: ListResourceRevisionsParams,
    signal: AbortSignal
  ) => Promise<SourceRevisionListResponse>;
  runDiff: (
    input: ResourceVersionDiffRequest,
    signal: AbortSignal
  ) => Promise<ResourceVersionDiffResponse>;
  onRevisionsLoaded?: (revisions: SourceRevisionItem[]) => void;
}

function changeBadgeClass(changeType: string): string {
  const normalized = changeType.toLowerCase();
  if (normalized === 'added') return styles.changeAdded ?? '';
  if (normalized === 'deleted') return styles.changeDeleted ?? '';
  if (normalized === 'renamed' || normalized === 'target_changed') return styles.changeRenamed ?? '';
  return styles.changeModified ?? '';
}

function formatLineRange(start?: number | null, end?: number | null): string {
  if (!start) return '—';
  if (!end || end === start) return `L${start}`;
  return `L${start}-L${end}`;
}

function formatRevisionOption(rev: SourceRevisionItem): string {
  const idPart = rev.commitSha ? `@${shortSha(rev.commitSha, 7)}` : `版本 ${shortSha(rev.revisionId, 7)}`;
  const refPart = rev.branch || rev.tag ? ` (${rev.branch ?? rev.tag})` : '';
  const timePart = rev.importedAt ? ` · ${formatFriendlyTime(rev.importedAt)}` : '';
  const curPart = rev.isCurrent ? ' · 当前版本' : '';
  return `${idPart}${refPart}${timePart}${curPart}`;
}

export function SourceEvolutionPanel({
  resourceId,
  resourceType,
  refreshTick,
  isInitialSyncPending = false,
  loadRevisions,
  runDiff,
  onRevisionsLoaded,
}: SourceEvolutionPanelProps): React.ReactElement {
  const [reloadTick, setReloadTick] = useState(0);
  const [revStatus, setRevStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revData, setRevData] = useState<SourceRevisionListResponse | null>(null);
  const [revError, setRevError] = useState<PlatformApiError | null>(null);

  // Revision filter & pagination state
  const [filterBranch, setFilterBranch] = useState('');
  const [filterCommitPrefix, setFilterCommitPrefix] = useState('');
  const [filterSince, setFilterSince] = useState('');
  const [filterUntil, setFilterUntil] = useState('');
  const [revOffset, setRevOffset] = useState(0);
  const [revLimit, setRevLimit] = useState(20);
  const [appliedFilter, setAppliedFilter] = useState<{
    branch: string;
    commitPrefix: string;
    since: string;
    until: string;
  }>({ branch: '', commitPrefix: '', since: '', until: '' });

  const [fromRevisionId, setFromRevisionId] = useState('');
  const [toRevisionId, setToRevisionId] = useState('');
  const [detailLevel, setDetailLevel] = useState<DiffDetailLevel>('standard');
  const [pathFilter, setPathFilter] = useState('');
  const [includeImpact, setIncludeImpact] = useState(true);
  const [useLlmSummary, setUseLlmSummary] = useState(false);

  const [diffStatus, setDiffStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [diffData, setDiffData] = useState<ResourceVersionDiffResponse | null>(null);
  const [diffError, setDiffError] = useState<PlatformApiError | null>(null);
  const diffAbortRef = useRef<AbortController | null>(null);
  const onRevisionsLoadedRef = useRef(onRevisionsLoaded);
  onRevisionsLoadedRef.current = onRevisionsLoaded;

  useEffect(() => {
    diffAbortRef.current?.abort();
    setDiffStatus('idle');
    setDiffData(null);
    setDiffError(null);
    setFromRevisionId('');
    setToRevisionId('');
    setPathFilter('');
    setFilterBranch('');
    setFilterCommitPrefix('');
    setFilterSince('');
    setFilterUntil('');
    setAppliedFilter({ branch: '', commitPrefix: '', since: '', until: '' });
    setRevOffset(0);
  }, [resourceId]);

  useEffect(() => {
    return () => {
      diffAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (isInitialSyncPending) {
      setRevStatus('ready');
      setRevData(null);
      setRevError(null);
      return;
    }
    const controller = new AbortController();
    setRevStatus('loading');
    setRevError(null);

    loadRevisions(
      {
        branch: appliedFilter.branch || undefined,
        commitPrefix: appliedFilter.commitPrefix || undefined,
        since: appliedFilter.since || undefined,
        until: appliedFilter.until || undefined,
        offset: revOffset,
        limit: revLimit,
      },
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) {
          return;
        }
        setRevData(res);
        setRevStatus('ready');
        const revisions = res.revisions ?? [];
        onRevisionsLoadedRef.current?.(revisions);
        if (revisions.length > 0) {
          const newest = revisions[0]!.revisionId;
          const older = revisions.length > 1 ? revisions[1]!.revisionId : newest;
          setToRevisionId((prev) =>
            prev && revisions.some((r) => r.revisionId === prev) ? prev : newest
          );
          setFromRevisionId((prev) =>
            prev && revisions.some((r) => r.revisionId === prev) ? prev : older
          );
        }
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) {
          return;
        }
        setRevError(toPlatformApiError(err));
        setRevStatus('error');
      });

    return () => controller.abort();
  }, [
    resourceId,
    refreshTick,
    reloadTick,
    loadRevisions,
    appliedFilter,
    revOffset,
    revLimit,
    isInitialSyncPending,
  ]);

  const handleApplyRevisionFilter = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setRevOffset(0);
      setAppliedFilter({
        branch: filterBranch.trim(),
        commitPrefix: filterCommitPrefix.trim(),
        since: filterSince.trim(),
        until: filterUntil.trim(),
      });
    },
    [filterBranch, filterCommitPrefix, filterSince, filterUntil]
  );

  const handleResetRevisionFilter = useCallback(() => {
    setFilterBranch('');
    setFilterCommitPrefix('');
    setFilterSince('');
    setFilterUntil('');
    setRevOffset(0);
    setAppliedFilter({ branch: '', commitPrefix: '', since: '', until: '' });
  }, []);

  const handleRunDiff = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      diffAbortRef.current?.abort();
      const controller = new AbortController();
      diffAbortRef.current = controller;
      setDiffStatus('loading');
      setDiffError(null);

      try {
        const result = await runDiff(
          {
            fromRevisionId: fromRevisionId || null,
            toRevisionId: toRevisionId || null,
            detailLevel,
            path: pathFilter.trim() || null,
            includeImpact,
            useLlmSummary,
          },
          controller.signal
        );
        if (controller.signal.aborted) {
          return;
        }
        setDiffData(result);
        setDiffStatus('ready');
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) {
          return;
        }
        setDiffError(toPlatformApiError(err));
        setDiffStatus('error');
      }
    },
    [runDiff, fromRevisionId, toRevisionId, detailLevel, pathFilter, includeImpact, useLlmSummary]
  );

  const revisions = revData?.revisions ?? [];
  const hasComparableRevisions = revisions.length >= 2;
  const semantic = diffData?.semanticSummary ?? null;
  const impact = diffData?.impactAnalysis ?? null;

  return (
    <section
      className={`${pageStyles.card} ${styles.section}`}
      aria-labelledby="source-evolution-heading"
      data-testid="source-evolution-panel"
    >
      <div className={pageStyles.pageHeader}>
        <div>
          <h2 id="source-evolution-heading" className={pageStyles.cardTitle}>
            版本对比与演化分析
          </h2>
          <p className={pageStyles.pageSubtitle}>
            选择任意两个历史版本，对比文件改动、代码结构变化、上下游影响与语义总结。
          </p>
        </div>
        <button
          type="button"
          className={pageStyles.btnSecondary}
          disabled={revStatus === 'loading'}
          onClick={() => setReloadTick((t) => t + 1)}
        >
          {revStatus === 'loading' ? '加载修订中...' : '刷新修订历史'}
        </button>
      </div>

      <form
        className={styles.diffControls}
        onSubmit={handleApplyRevisionFilter}
        aria-label="修订历史筛选与分页"
        data-testid="revision-filter-form"
      >
        <div className={pageStyles.field}>
          <label htmlFor="rev-filter-branch" className={pageStyles.label}>
            分支
          </label>
          <input
            id="rev-filter-branch"
            type="text"
            className={`${pageStyles.input} ${pageStyles.mono}`}
            placeholder="例如：main"
            value={filterBranch}
            onChange={(e) => setFilterBranch(e.target.value)}
          />
        </div>
        <div className={pageStyles.field}>
          <label htmlFor="rev-filter-commit" className={pageStyles.label}>
            Commit 前缀
          </label>
          <input
            id="rev-filter-commit"
            type="text"
            className={`${pageStyles.input} ${pageStyles.mono}`}
            placeholder="例如：49d263f"
            value={filterCommitPrefix}
            onChange={(e) => setFilterCommitPrefix(e.target.value)}
          />
        </div>
        <div className={pageStyles.field}>
          <label htmlFor="rev-filter-since" className={pageStyles.label}>
            起始日期
          </label>
          <input
            id="rev-filter-since"
            type="text"
            className={`${pageStyles.input} ${pageStyles.mono}`}
            placeholder="YYYY-MM-DD"
            value={filterSince}
            onChange={(e) => setFilterSince(e.target.value)}
          />
        </div>
        <div className={pageStyles.field}>
          <label htmlFor="rev-filter-until" className={pageStyles.label}>
            截止日期
          </label>
          <input
            id="rev-filter-until"
            type="text"
            className={`${pageStyles.input} ${pageStyles.mono}`}
            placeholder="YYYY-MM-DD"
            value={filterUntil}
            onChange={(e) => setFilterUntil(e.target.value)}
          />
        </div>
        <div className={pageStyles.field}>
          <label htmlFor="rev-filter-limit" className={pageStyles.label}>
            每页条数
          </label>
          <select
            id="rev-filter-limit"
            className={pageStyles.select}
            value={revLimit}
            onChange={(e) => {
              setRevLimit(Number(e.target.value) || 20);
              setRevOffset(0);
            }}
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>
        <div className={pageStyles.rowActions}>
          <button
            type="submit"
            className={pageStyles.btnSecondary}
            disabled={revStatus === 'loading'}
            data-testid="revision-filter-submit"
          >
            按条件筛选
          </button>
          <button
            type="button"
            className={pageStyles.btnSecondary}
            disabled={revStatus === 'loading'}
            onClick={handleResetRevisionFilter}
          >
            重置
          </button>
        </div>
      </form>

      {isInitialSyncPending ? (
        <div className={pageStyles.noticeInfo} role="status" data-testid="revisions-syncing-notice">
          资源正在同步至 KnowledgeWeaver（SYNC_PENDING），首次入库完成后将自动加载修订历史与五层版本对比。
        </div>
      ) : revStatus === 'loading' ? (
        <LoadingSkeleton label="正在加载 KnowledgeWeaver 来源修订历史..." rows={2} />
      ) : revStatus === 'error' && revError ? (
        revError.status === 404 || revError.status === 422 ? (
          <EmptyState
            title="该资源尚未在 KnowledgeWeaver 生成修订记录"
            description={
              resourceType === 'GIT_REPOSITORY'
                ? '请在完成 GitHub 仓库首次同步或点击「一键刷新仓库」后查看修订历史与版本对比。'
                : '当前文件资源尚未完成同步或暂无可对比的历史修订。'
            }
          />
        ) : (
          <ErrorAlert error={revError} onRetry={() => setReloadTick((t) => t + 1)} />
        )
      ) : revisions.length === 0 ? (
        <EmptyState
          title="暂无修订历史记录"
          description={
            resourceType === 'GIT_REPOSITORY'
              ? 'KnowledgeWeaver 尚未记录该仓库的修订快照；请等待首次同步完成或点击「一键刷新仓库」。'
              : 'KnowledgeWeaver 尚未记录该文件资源的修订快照；同步完成或追加同格式新版本后将自动展示。'
          }
        />
      ) : (
        <>
          <div className={pageStyles.tableWrap}>
            <table className={pageStyles.table} aria-label="来源修订历史列表" data-testid="source-revisions-table">
              <thead>
                <tr>
                  <th scope="col">版本 / Commit</th>
                  <th scope="col">分支 / 标签</th>
                  <th scope="col">文件数</th>
                  <th scope="col">同步时间</th>
                  <th scope="col">对比选择</th>
                </tr>
              </thead>
              <tbody>
                {revisions.map((rev) => (
                  <tr key={rev.revisionId} data-testid={`source-revision-row-${rev.revisionId}`}>
                    <td>
                      <div className={pageStyles.itemTitleRow}>
                        <code className={pageStyles.mono} title={rev.commitSha ?? rev.revisionId}>
                          {rev.commitSha ? `@${shortSha(rev.commitSha, 7)}` : `版本 ${shortSha(rev.revisionId, 7)}`}
                        </code>
                        {rev.isCurrent ? (
                          <span className={styles.currentRevBadge} data-testid="revision-current-badge">
                            当前版本
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      {rev.branch ? (
                        <div>
                          <code className={pageStyles.mono}>{rev.branch}</code>
                        </div>
                      ) : null}
                      {rev.tag ? (
                        <div>
                          <code className={pageStyles.mono}>{rev.tag}</code>
                        </div>
                      ) : null}
                      {!rev.branch && !rev.tag ? <span className={pageStyles.hint}>—</span> : null}
                    </td>
                    <td>
                      <strong>{rev.fileCount}</strong> 个文件
                    </td>
                    <td title={rev.importedAt}>{formatFriendlyTime(rev.importedAt)}</td>
                    <td>
                      <div className={pageStyles.rowActions}>
                        <button
                          type="button"
                          className={pageStyles.btnSecondary}
                          aria-pressed={fromRevisionId === rev.revisionId}
                          onClick={() => setFromRevisionId(rev.revisionId)}
                        >
                          {fromRevisionId === rev.revisionId ? '已选为旧版' : '设为旧版'}
                        </button>
                        <button
                          type="button"
                          className={pageStyles.btnSecondary}
                          aria-pressed={toRevisionId === rev.revisionId}
                          onClick={() => setToRevisionId(rev.revisionId)}
                        >
                          {toRevisionId === rev.revisionId ? '已选为新版' : '设为新版'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {revData ? (
            <div className={pageStyles.pageHeader} data-testid="revision-pagination-bar">
              <span className={pageStyles.hint}>
                共 {revData.totalRevisions} 条匹配修订，当前展示第 {revOffset + 1}–
                {revOffset + revisions.length} 条
              </span>
              <div className={pageStyles.rowActions}>
                <button
                  type="button"
                  className={pageStyles.btnSecondary}
                  disabled={revOffset <= 0}
                  onClick={() => setRevOffset((prev) => Math.max(0, prev - revLimit))}
                  data-testid="revision-page-prev"
                >
                  上一页
                </button>
                <button
                  type="button"
                  className={pageStyles.btnSecondary}
                  disabled={!revData.hasMore}
                  onClick={() =>
                    setRevOffset((prev) =>
                      revData.nextOffset != null ? revData.nextOffset : prev + revLimit
                    )
                  }
                  data-testid="revision-page-next"
                >
                  下一页
                </button>
              </div>
            </div>
          ) : null}

          <form
            className={styles.section}
            onSubmit={handleRunDiff}
            aria-label="五层版本对比配置"
            data-testid="version-diff-form"
          >
            <div className={styles.diffControls}>
              <div className={pageStyles.field}>
                <label htmlFor="diff-from-revision" className={pageStyles.label}>
                  旧版本
                </label>
                <select
                  id="diff-from-revision"
                  className={pageStyles.select}
                  value={fromRevisionId}
                  onChange={(e) => setFromRevisionId(e.target.value)}
                >
                  {revisions.map((rev) => (
                    <option key={rev.revisionId} value={rev.revisionId}>
                      {formatRevisionOption(rev)}
                    </option>
                  ))}
                </select>
              </div>

              <div className={pageStyles.field}>
                <label htmlFor="diff-to-revision" className={pageStyles.label}>
                  新版本
                </label>
                <select
                  id="diff-to-revision"
                  className={pageStyles.select}
                  value={toRevisionId}
                  onChange={(e) => setToRevisionId(e.target.value)}
                >
                  {revisions.map((rev) => (
                    <option key={rev.revisionId} value={rev.revisionId}>
                      {formatRevisionOption(rev)}
                    </option>
                  ))}
                </select>
              </div>

              <div className={pageStyles.field}>
                <label htmlFor="diff-detail-level" className={pageStyles.label}>
                  详细程度
                </label>
                <select
                  id="diff-detail-level"
                  className={pageStyles.select}
                  value={detailLevel}
                  onChange={(e) =>
                    setDetailLevel(e.target.value as 'summary' | 'standard' | 'full')
                  }
                >
                  <option value="standard">标准对比</option>
                  <option value="summary">仅摘要概览</option>
                  <option value="full">完整详尽</option>
                </select>
              </div>

              <div className={pageStyles.field}>
                <label htmlFor="diff-path-filter" className={pageStyles.label}>
                  限定文件路径（可选）
                </label>
                <input
                  id="diff-path-filter"
                  type="text"
                  className={`${pageStyles.input} ${pageStyles.mono}`}
                  placeholder="例如：src/engine.py"
                  value={pathFilter}
                  onChange={(e) => setPathFilter(e.target.value)}
                />
              </div>
            </div>

            <div className={pageStyles.pageHeader}>
              <div className={styles.checkboxGroup}>
                <label htmlFor="diff-include-impact" className={styles.checkboxLabel}>
                  <input
                    id="diff-include-impact"
                    type="checkbox"
                    checked={includeImpact}
                    onChange={(e) => setIncludeImpact(e.target.checked)}
                  />
                  <span>包含上游调用方与模块影响分析</span>
                </label>

                <label htmlFor="diff-use-llm-summary" className={styles.checkboxLabel}>
                  <input
                    id="diff-use-llm-summary"
                    type="checkbox"
                    checked={useLlmSummary}
                    onChange={(e) => setUseLlmSummary(e.target.checked)}
                  />
                  <span>启用 AI 语义变更总结</span>
                </label>
              </div>

              <button
                type="submit"
                className={pageStyles.btnPrimary}
                disabled={diffStatus === 'loading' || revisions.length === 0}
              >
                {diffStatus === 'loading' ? '正在对比...' : '开始版本对比'}
              </button>
            </div>

            {!hasComparableRevisions ? (
              <p className={pageStyles.hint}>
                {resourceType === 'GIT_REPOSITORY'
                  ? '当前仅存在 1 个修订快照；如需跨版本对比，请点击「一键刷新仓库」同步新提交后再选择不同基准/目标修订。'
                  : '当前仅存在 1 个修订快照；如需跨版本对比，请先在上方追加同格式族新版本后再选择不同基准/目标修订。'}
              </p>
            ) : null}
          </form>

          {diffStatus === 'loading' ? (
            <LoadingSkeleton label="正在执行五层版本 Diff 与调用链影响分析..." rows={3} />
          ) : diffStatus === 'error' && diffError ? (
            <ErrorAlert error={diffError} />
          ) : diffData ? (
            <div className={styles.section} data-testid="version-diff-report">
              {/* Layer 5: Semantic Summary + File Metrics */}
              <article className={styles.layerCard} data-testid="diff-layer-semantic">
                <div className={styles.layerHeader}>
                  <div className={pageStyles.itemTitleRow}>
                    <span className={styles.layerTag}>Layer 5 · 语义总结</span>
                    <h3 className={styles.layerTitle}>
                      版本演化摘要（
                      <code className={pageStyles.mono}>
                        {diffData.fromCommitSha && diffData.fromCommitSha !== diffData.toCommitSha
                          ? shortSha(diffData.fromCommitSha, 10)
                          : `rev:${shortSha(diffData.fromRevisionId, 10)}`}
                      </code>{' '}
                      →{' '}
                      <code className={pageStyles.mono}>
                        {diffData.toCommitSha && diffData.fromCommitSha !== diffData.toCommitSha
                          ? shortSha(diffData.toCommitSha, 10)
                          : `rev:${shortSha(diffData.toRevisionId, 10)}`}
                      </code>
                      ）
                    </h3>
                  </div>
                  <span className={pageStyles.hint}>
                    {semantic?.llmGenerated ? 'LLM 语义总结' : '结构化规则总结'} · 文件总数{' '}
                    {diffData.fileCountBefore} → {diffData.fileCountAfter}
                  </span>
                </div>

                <div className={pageStyles.noticeInfo} role="note">
                  {semantic?.narrative || '未检测到显著语义变更。'}
                </div>

                <div className={styles.metricsGrid}>
                  <div className={styles.metricCard}>
                    <span className={styles.metricLabel}>新增文件 (Added)</span>
                    <span className={`${styles.metricValue} ${styles.metricAdded}`}>
                      +{diffData.filesAdded}
                    </span>
                  </div>
                  <div className={styles.metricCard}>
                    <span className={styles.metricLabel}>修改文件 (Modified)</span>
                    <span className={`${styles.metricValue} ${styles.metricModified}`}>
                      ~{diffData.filesModified}
                    </span>
                  </div>
                  <div className={styles.metricCard}>
                    <span className={styles.metricLabel}>删除文件 (Deleted)</span>
                    <span className={`${styles.metricValue} ${styles.metricDeleted}`}>
                      -{diffData.filesDeleted}
                    </span>
                  </div>
                  <div className={styles.metricCard}>
                    <span className={styles.metricLabel}>重命名文件 (Renamed)</span>
                    <span className={`${styles.metricValue} ${styles.metricRenamed}`}>
                      {diffData.filesRenamed}
                    </span>
                  </div>
                </div>

                {semantic &&
                ((semantic.functionalChanges?.length ?? 0) > 0 ||
                  (semantic.structuralChanges?.length ?? 0) > 0 ||
                  (semantic.dependencyChanges?.length ?? 0) > 0 ||
                  (semantic.compatibilityRisks?.length ?? 0) > 0) ? (
                  <div className={styles.semanticGrid}>
                    {semantic.functionalChanges && semantic.functionalChanges.length > 0 ? (
                      <div className={styles.semanticBox}>
                        <h4 className={styles.semanticBoxTitle}>功能变更</h4>
                        <ul className={styles.semanticList}>
                          {semantic.functionalChanges.map((item, idx) => (
                            <li key={`fn-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {semantic.structuralChanges && semantic.structuralChanges.length > 0 ? (
                      <div className={styles.semanticBox}>
                        <h4 className={styles.semanticBoxTitle}>结构变更</h4>
                        <ul className={styles.semanticList}>
                          {semantic.structuralChanges.map((item, idx) => (
                            <li key={`st-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {semantic.dependencyChanges && semantic.dependencyChanges.length > 0 ? (
                      <div className={styles.semanticBox}>
                        <h4 className={styles.semanticBoxTitle}>依赖变更</h4>
                        <ul className={styles.semanticList}>
                          {semantic.dependencyChanges.map((item, idx) => (
                            <li key={`dep-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {semantic.compatibilityRisks && semantic.compatibilityRisks.length > 0 ? (
                      <div className={styles.semanticBox}>
                        <h4 className={styles.semanticBoxTitle}>兼容性风险</h4>
                        <ul className={styles.semanticList}>
                          {semantic.compatibilityRisks.map((item, idx) => (
                            <li key={`risk-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </article>

              {/* Layer 1: File-level diffs */}
              <article className={styles.layerCard} data-testid="diff-layer-files">
                <div className={styles.layerHeader}>
                  <div className={pageStyles.itemTitleRow}>
                    <span className={styles.layerTag}>Layer 1 · 文件变更</span>
                    <h3 className={styles.layerTitle}>
                      文件差异清单 ({diffData.fileDiffs.length})
                    </h3>
                  </div>
                </div>
                {diffData.fileDiffs.length === 0 ? (
                  <p className={pageStyles.hint}>两个修订之间无文件级差异。</p>
                ) : (
                  <div className={pageStyles.tableWrap}>
                    <table className={pageStyles.table} aria-label="文件差异列表">
                      <thead>
                        <tr>
                          <th scope="col">文件路径</th>
                          <th scope="col">变更类型</th>
                          <th scope="col">行数增删</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diffData.fileDiffs.map((f, idx) => (
                          <tr key={`${f.path}-${idx}`}>
                            <td>
                              <code className={pageStyles.mono}>{f.path}</code>
                              {f.previousPath ? (
                                <div className={`${pageStyles.hint} ${pageStyles.mono}`}>
                                  原路径：{f.previousPath}
                                </div>
                              ) : null}
                            </td>
                            <td>
                              <span
                                className={`${styles.changeBadge} ${changeBadgeClass(f.changeType)}`}
                              >
                                {f.changeType}
                              </span>
                            </td>
                            <td className={pageStyles.mono}>
                              <span className={styles.metricAdded}>+{f.linesAdded}</span> /{' '}
                              <span className={styles.metricDeleted}>-{f.linesRemoved}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>

              {/* Layer 3: Python AST Code Structure Changes */}
              <article className={styles.layerCard} data-testid="diff-layer-ast">
                <div className={styles.layerHeader}>
                  <div className={pageStyles.itemTitleRow}>
                    <span className={styles.layerTag}>Layer 3 · Python AST</span>
                    <h3 className={styles.layerTitle}>
                      代码结构变更 ({diffData.codeChanges.length})
                    </h3>
                  </div>
                </div>
                {diffData.codeChanges.length === 0 ? (
                  <p className={pageStyles.hint}>本次对比未检测到 Python AST 符号结构变更。</p>
                ) : (
                  <div className={pageStyles.tableWrap}>
                    <table className={pageStyles.table} aria-label="AST 代码结构变更">
                      <thead>
                        <tr>
                          <th scope="col">符号与类型</th>
                          <th scope="col">变更</th>
                          <th scope="col">签名与详情</th>
                          <th scope="col">文件与行号</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diffData.codeChanges.map((cc, idx) => (
                          <tr key={`${cc.path}-${cc.symbolName}-${idx}`}>
                            <td>
                              <div>
                                <strong className={pageStyles.mono}>{cc.symbolName}</strong>
                              </div>
                              <span className={pageStyles.hint}>{cc.symbolKind}</span>
                            </td>
                            <td>
                              <span
                                className={`${styles.changeBadge} ${changeBadgeClass(cc.changeType)}`}
                              >
                                {cc.changeType}
                              </span>
                            </td>
                            <td>
                              <div>{cc.detail}</div>
                              {cc.oldSignature || cc.newSignature ? (
                                <div className={styles.signatureDiff}>
                                  {cc.oldSignature ? (
                                    <span className={styles.sigOld}>- {cc.oldSignature}</span>
                                  ) : null}
                                  {cc.newSignature ? (
                                    <span className={styles.sigNew}>+ {cc.newSignature}</span>
                                  ) : null}
                                </div>
                              ) : null}
                            </td>
                            <td>
                              <div className={pageStyles.mono}>{cc.path}</div>
                              <div className={pageStyles.hint}>
                                {formatLineRange(cc.oldLineStart, cc.oldLineEnd)} →{' '}
                                {formatLineRange(cc.newLineStart, cc.newLineEnd)}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>

              {/* Layer 4: Call-Graph Changes */}
              <article className={styles.layerCard} data-testid="diff-layer-calls">
                <div className={styles.layerHeader}>
                  <div className={pageStyles.itemTitleRow}>
                    <span className={styles.layerTag}>Layer 4 · 调用图变更</span>
                    <h3 className={styles.layerTitle}>
                      函数调用关系变更 ({diffData.callChanges.length})
                    </h3>
                  </div>
                </div>
                {diffData.callChanges.length === 0 ? (
                  <p className={pageStyles.hint}>本次对比未检测到函数调用关系变更。</p>
                ) : (
                  <div className={pageStyles.tableWrap}>
                    <table className={pageStyles.table} aria-label="调用关系变更">
                      <thead>
                        <tr>
                          <th scope="col">调用方 (Caller)</th>
                          <th scope="col">被调用方 (Callee)</th>
                          <th scope="col">变更类型</th>
                          <th scope="col">所在文件</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diffData.callChanges.map((call, idx) => (
                          <tr key={`${call.caller}-${call.callee}-${idx}`}>
                            <td className={pageStyles.mono}>{call.caller}</td>
                            <td className={pageStyles.mono}>
                              {call.previousCallee ? (
                                <>
                                  <span className={styles.sigOld}>{call.previousCallee}</span> →{' '}
                                </>
                              ) : null}
                              {call.callee}
                            </td>
                            <td>
                              <span
                                className={`${styles.changeBadge} ${changeBadgeClass(call.changeType)}`}
                              >
                                {call.changeType}
                              </span>
                            </td>
                            <td className={pageStyles.mono}>{call.path}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>

              {/* Impact Analysis */}
              {impact ? (
                <article className={styles.layerCard} data-testid="diff-impact-analysis">
                  <div className={styles.layerHeader}>
                    <div className={pageStyles.itemTitleRow}>
                      <span className={styles.layerTag}>影响面分析</span>
                      <h3 className={styles.layerTitle}>变更影响模块与上游调用方</h3>
                    </div>
                  </div>
                  {impact.summary ? <p className={pageStyles.itemMeta}>{impact.summary}</p> : null}

                  {impact.affectedModules && impact.affectedModules.length > 0 ? (
                    <div className={pageStyles.field}>
                      <span className={pageStyles.label}>
                        受影响模块 ({impact.affectedModules.length})
                      </span>
                      <div className={styles.chipList}>
                        {impact.affectedModules.map((mod) => (
                          <span key={mod} className={styles.chip}>
                            {mod}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {impact.changedSymbols && impact.changedSymbols.length > 0 ? (
                    <div className={pageStyles.field}>
                      <span className={pageStyles.label}>
                        变更符号 ({impact.changedSymbols.length})
                      </span>
                      <div className={styles.chipList}>
                        {impact.changedSymbols.map((sym) => (
                          <span key={sym} className={styles.chip}>
                            {sym}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {(impact.addedDependencies && impact.addedDependencies.length > 0) ||
                  (impact.removedDependencies && impact.removedDependencies.length > 0) ? (
                    <div className={styles.semanticGrid}>
                      {impact.addedDependencies && impact.addedDependencies.length > 0 ? (
                        <div className={styles.semanticBox}>
                          <h4 className={styles.semanticBoxTitle}>
                            新增依赖 ({impact.addedDependencies.length})
                          </h4>
                          <div className={styles.chipList}>
                            {impact.addedDependencies.map((dep) => (
                              <span key={`add-${dep}`} className={`${styles.chip} ${styles.changeAdded}`}>
                                + {dep}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {impact.removedDependencies && impact.removedDependencies.length > 0 ? (
                        <div className={styles.semanticBox}>
                          <h4 className={styles.semanticBoxTitle}>
                            移除依赖 ({impact.removedDependencies.length})
                          </h4>
                          <div className={styles.chipList}>
                            {impact.removedDependencies.map((dep) => (
                              <span key={`rem-${dep}`} className={`${styles.chip} ${styles.changeDeleted}`}>
                                - {dep}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {impact.directCallers && impact.directCallers.length > 0 ? (
                    <div className={pageStyles.tableWrap}>
                      <table className={pageStyles.table} aria-label="上游受影响调用方">
                        <thead>
                          <tr>
                            <th scope="col">上游调用方 (Caller)</th>
                            <th scope="col">目标符号 (Callee)</th>
                            <th scope="col">跳数</th>
                            <th scope="col">文件与行号</th>
                          </tr>
                        </thead>
                        <tbody>
                          {impact.directCallers.map((edge, idx) => (
                            <tr key={`${edge.caller}-${edge.callee}-${idx}`}>
                              <td className={pageStyles.mono}>{edge.caller}</td>
                              <td className={pageStyles.mono}>{edge.callee}</td>
                              <td>{edge.depth}</td>
                              <td className={pageStyles.mono}>
                                {edge.path}{' '}
                                {edge.lineStart
                                  ? `(${formatLineRange(edge.lineStart, edge.lineEnd)})`
                                  : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </article>
              ) : null}

              {/* Layer 2: Unified Text Diff Hunks */}
              <article className={styles.layerCard} data-testid="diff-layer-hunks">
                <div className={styles.layerHeader}>
                  <div className={pageStyles.itemTitleRow}>
                    <span className={styles.layerTag}>Layer 2 · 文本 Hunk</span>
                    <h3 className={styles.layerTitle}>
                      统一文本差异块 ({diffData.textHunks.length})
                    </h3>
                  </div>
                </div>
                {diffData.textHunks.length === 0 ? (
                  <p className={pageStyles.hint}>
                    {diffData.detailLevel === 'summary'
                      ? 'summary 模式不返回逐行文本 Hunk；切换至 standard 或 full 查看详情。'
                      : '本次对比无文本差异块。'}
                  </p>
                ) : (
                  <div className={pageStyles.listStack}>
                    {diffData.textHunks.map((hunk, idx) => (
                      <details
                        key={`${hunk.path}-${hunk.oldStart}-${hunk.newStart}-${idx}`}
                        className={styles.hunkDetails}
                        open={idx < 2}
                      >
                        <summary className={styles.hunkSummary}>
                          #{idx + 1} {hunk.path} (@@ -{hunk.oldStart},{hunk.oldCount} +
                          {hunk.newStart},{hunk.newCount} @@)
                        </summary>
                        <pre className={styles.hunkPre}>
                          {hunk.lines.map((line, lineIdx) => {
                            const lineClass = line.startsWith('+')
                              ? styles.hunkLineAdd
                              : line.startsWith('-')
                                ? styles.hunkLineDel
                                : styles.hunkLineCtx;
                            return (
                              <span key={lineIdx} className={lineClass}>
                                {line}
                              </span>
                            );
                          })}
                        </pre>
                      </details>
                    ))}
                  </div>
                )}
              </article>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
