import React from 'react';
import type { ResultReferenceItem, ToolTraceItem } from '../api/types';
import { parseCitationLocation } from '../utils/citations';
import { shortSha } from '../utils/format';
import { getKwToolMeta, type KwToolCategory } from './kwToolCatalog';
import styles from './InvestigationTracePanel.module.css';

function categoryBadgeClass(category: KwToolCategory): string {
  if (category === 'retrieval') return styles.catRetrieval ?? '';
  if (category === 'evolution') return styles.catEvolution ?? '';
  return styles.catDiscovery ?? '';
}

function stepBorderClass(category: KwToolCategory, hasError: boolean): string {
  if (hasError) return styles.traceStepError ?? '';
  if (category === 'retrieval') return styles.traceStepRetrieval ?? '';
  if (category === 'evolution') return styles.traceStepEvolution ?? '';
  return styles.traceStepDiscovery ?? '';
}

function stringArg(args: Record<string, unknown> | null | undefined, key: string): string | null {
  const val = args?.[key];
  if (typeof val === 'string' && val.trim()) {
    return val.trim();
  }
  return null;
}

function numberArg(args: Record<string, unknown> | null | undefined, key: string): number | null {
  const val = args?.[key];
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  return null;
}

function describeTraceStepForHuman(trace: ToolTraceItem): string {
  const args = trace.arguments;
  const query = stringArg(args, 'query') ?? stringArg(args, 'pattern');
  const path = stringArg(args, 'path') ?? stringArg(args, 'path_glob');
  const symbol = stringArg(args, 'symbol');
  const pageStart = numberArg(args, 'page_start');
  const pageEnd = numberArg(args, 'page_end');
  const lineStart = numberArg(args, 'line_start');
  const lineEnd = numberArg(args, 'line_end');
  const hasRev = Boolean(stringArg(args, 'revision_id'));

  switch (trace.toolName) {
    case 'list_sources':
      return '查阅当前知识库包含的资料清单';
    case 'list_source_revisions':
      return '查看资料的历史版本记录';
    case 'get_document_outline':
      return path
        ? `浏览「${path}」的章节与结构目录${hasRev ? '（历史版本）' : ''}`
        : `浏览文档与代码的整体结构目录${hasRev ? '（历史版本）' : ''}`;
    case 'grep_text':
      return query
        ? `在原文中精确查找「${query}」${path ? `（范围：${path}）` : ''}${hasRev ? '（历史版本）' : ''}`
        : '在原文中执行精确文本搜索';
    case 'bm25':
    case 'bm25_search':
      return query ? `按关键词检索相关段落：「${query}」` : '按关键词检索相关资料';
    case 'dense':
    case 'dense_search':
      return query ? `按语义检索相关内容：「${query}」` : '按语义检索相关资料';
    case 'symbol':
    case 'symbol_search':
      return query ? `查找代码定义与符号：「${query}」` : '查找相关代码符号';
    case 'graph':
    case 'graph_expand':
      return '沿关联关系扩展相关上下文';
    case 'read_context': {
      const locParts: string[] = [];
      if (path) locParts.push(path);
      if (pageStart !== null) {
        locParts.push(pageEnd && pageEnd !== pageStart ? `第 ${pageStart}–${pageEnd} 页` : `第 ${pageStart} 页`);
      } else if (lineStart !== null) {
        locParts.push(lineEnd && lineEnd !== lineStart ? `第 ${lineStart}–${lineEnd} 行` : `第 ${lineStart} 行`);
      }
      if (hasRev) locParts.push('历史版本');
      return locParts.length > 0 ? `精读原文片段（${locParts.join(' · ')}）` : '展开并精读命中的原文上下文';
    }
    case 'diff_versions':
      return path ? `对比「${path}」在两个版本之间的具体改动` : '对比新旧版本的文档与代码差异';
    case 'trace_call_graph':
      return symbol ? `分析「${symbol}」的上下游调用关系` : '追踪代码调用链路';
    case 'get_evidence':
      return '核对原始证据出处与准确位置';
    default: {
      const meta = getKwToolMeta(trace.toolName);
      return meta.label;
    }
  }
}

function formatTraceArguments(args: Record<string, unknown> | null | undefined): string | null {
  if (!args || Object.keys(args).length === 0) {
    return null;
  }
  const parts: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    const rendered = typeof value === 'string' ? value : JSON.stringify(value);
    parts.push(`${key}=${rendered.length > 100 ? `${rendered.slice(0, 97)}...` : rendered}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export interface InvestigationTracePanelProps {
  toolTraces?: readonly ToolTraceItem[] | null;
  compact?: boolean;
  testId?: string;
}

export function InvestigationTracePanel({
  toolTraces,
  testId = 'investigation-tool-traces',
}: InvestigationTracePanelProps): React.ReactElement | null {
  if (!toolTraces || toolTraces.length === 0) {
    return null;
  }

  let retrievalCount = 0;
  let discoveryCount = 0;
  let evolutionCount = 0;
  let totalElapsedMs = 0;
  let totalNewEvidence = 0;

  for (const trace of toolTraces) {
    const meta = getKwToolMeta(trace.toolName);
    if (meta.category === 'retrieval') retrievalCount += 1;
    else if (meta.category === 'evolution') evolutionCount += 1;
    else discoveryCount += 1;

    if (typeof trace.elapsedMs === 'number' && Number.isFinite(trace.elapsedMs)) {
      totalElapsedMs += trace.elapsedMs;
    }
    if (typeof trace.newEvidenceCount === 'number' && Number.isFinite(trace.newEvidenceCount)) {
      totalNewEvidence += trace.newEvidenceCount;
    }
  }

  const elapsedSummary =
    totalElapsedMs >= 1000
      ? `${(totalElapsedMs / 1000).toFixed(2)} 秒`
      : totalElapsedMs > 0
        ? `${totalElapsedMs} 毫秒`
        : null;

  return (
    <details className={styles.wrapper} data-testid={`${testId}-details`}>
      <summary className={styles.summaryToggle}>
        <span>
          查看调查过程（共 {toolTraces.length} 步
          {totalNewEvidence > 0 ? ` · 核对 ${totalNewEvidence} 条依据` : ''}
          {elapsedSummary ? ` · 耗时 ${elapsedSummary}` : ''}）
        </span>
      </summary>

      <div className={styles.panel} data-testid={testId}>
        <div className={styles.summaryRow}>
          {retrievalCount > 0 ? (
            <span className={`${styles.metricPill} ${styles.catRetrieval}`}>
              资料检索 {retrievalCount} 次
            </span>
          ) : null}
          {discoveryCount > 0 ? (
            <span className={`${styles.metricPill} ${styles.catDiscovery}`}>
              目录与精读 {discoveryCount} 次
            </span>
          ) : null}
          {evolutionCount > 0 ? (
            <span className={`${styles.metricPill} ${styles.catEvolution}`}>
              版本与调用对比 {evolutionCount} 次
            </span>
          ) : null}
          {totalNewEvidence > 0 ? (
            <span className={styles.metricPill}>新增依据 +{totalNewEvidence}</span>
          ) : null}
        </div>

        <ol className={styles.traceList} aria-label="Agent 调查过程">
          {toolTraces.map((trace, index) => {
            const stepNumber = typeof trace.step === 'number' ? trace.step : index + 1;
            const meta = getKwToolMeta(trace.toolName);
            const hasError = Boolean(trace.errorCode);
            const outcomeParts: string[] = [];
            if (typeof trace.hitCount === 'number' && trace.hitCount > 0) {
              outcomeParts.push(`找到 ${trace.hitCount} 处`);
            }
            if (typeof trace.newEvidenceCount === 'number' && trace.newEvidenceCount > 0) {
              outcomeParts.push(`采纳 ${trace.newEvidenceCount} 条依据`);
            }
            if (hasError) {
              outcomeParts.push('该步未命中或失败');
            }

            return (
              <li
                key={`${stepNumber}-${trace.toolName}-${index}`}
                className={`${styles.traceStep} ${stepBorderClass(meta.category, hasError)}`}
                data-testid={`tool-trace-step-${stepNumber}`}
                data-tool-name={trace.toolName}
              >
                <div className={styles.stepHeader}>
                  <div className={styles.stepTitleGroup}>
                    <span className={styles.stepIndex}>{stepNumber}</span>
                    <span className={`${styles.metricPill} ${categoryBadgeClass(meta.category)}`}>
                      {meta.categoryLabel}
                    </span>
                    <span>{describeTraceStepForHuman(trace)}</span>
                  </div>
                  {outcomeParts.length > 0 ? (
                    <span className={styles.stepOutcome}>{outcomeParts.join(' · ')}</span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>

        <details className={styles.rawDetails} data-testid={`${testId}-raw-details`}>
          <summary className={styles.summaryToggle}>技术详情（原始工具调用参数）</summary>
          <div className={styles.rawList}>
            {toolTraces.map((trace, index) => {
              const stepNumber = typeof trace.step === 'number' ? trace.step : index + 1;
              const argsPreview = formatTraceArguments(trace.arguments);
              return (
                <div key={`raw-${stepNumber}-${index}`} className={styles.rawStep}>
                  #{stepNumber} {trace.toolName}
                  {typeof trace.elapsedMs === 'number' ? ` (${trace.elapsedMs}ms)` : ''}
                  {trace.errorCode ? ` [error=${trace.errorCode}]` : ''}
                  {argsPreview ? ` — ${argsPreview}` : ''}
                </div>
              );
            })}
          </div>
        </details>
      </div>
    </details>
  );
}

export interface CitationRevisionBadgesProps {
  isHistorical?: boolean | null;
  sourceRevisionId?: string | null;
  commitSha?: string | null;
  resourceVersionId?: string | null;
}

export function CitationRevisionBadges({
  isHistorical,
  sourceRevisionId,
  commitSha,
  resourceVersionId,
}: CitationRevisionBadgesProps): React.ReactElement | null {
  if (!isHistorical && !sourceRevisionId && !commitSha && !resourceVersionId) {
    return null;
  }
  return (
    <span className={styles.citationBadges} data-testid="citation-revision-badges">
      {isHistorical ? (
        <span className={styles.historicalBadge} title="该依据来自历史版本">
          历史版本
        </span>
      ) : (
        <span className={styles.currentVersionBadge} title="该依据来自当前版本">
          当前版本
        </span>
      )}
      {commitSha ? (
        <span className={styles.shaPill} title={`Commit: ${commitSha}`}>
          @{shortSha(commitSha, 7)}
        </span>
      ) : null}
    </span>
  );
}

export interface CitationSourceListProps {
  references: readonly ResultReferenceItem[];
  checkingRefId: string | null;
  onOpenReference: (ref: ResultReferenceItem) => void;
  previewingRefId?: string | null;
  activePreviewRefId?: string | null;
  onPreviewReference?: (ref: ResultReferenceItem) => void;
  testId?: string;
}

export function CitationSourceList({
  references,
  checkingRefId,
  onOpenReference,
  previewingRefId = null,
  activePreviewRefId = null,
  onPreviewReference,
  testId = 'citation-source-list',
}: CitationSourceListProps): React.ReactElement | null {
  if (references.length === 0) {
    return null;
  }

  return (
    <div className={styles.citationGrid} data-testid={testId}>
      {references.map((ref, idx) => {
        const parsed = parseCitationLocation(ref);
        const canOpen = Boolean(ref.knowledgeBaseId && ref.resourceId);
        const isChecking = checkingRefId === ref.id;
        const isPreviewing = previewingRefId === ref.id;
        const isActivePreview = activePreviewRefId === ref.id;

        return (
          <article
            key={ref.id}
            className={`${styles.citationCard} ${isActivePreview ? styles.citationCardActive : ''}`}
            data-testid={`result-reference-${ref.id}`}
          >
            <div className={styles.citationHeader}>
              {canOpen ? (
                <button
                  type="button"
                  className={styles.citationTitleBtn}
                  disabled={isChecking}
                  onClick={() => onOpenReference(ref)}
                  title="校验访问权限并打开对应文件与位置"
                >
                  <span className={styles.citationIndex}>{idx + 1}</span>
                  <span>{parsed.displayHeader}</span>
                  <span style={{ fontSize: '0.78rem', fontWeight: 500 }}>
                    {isChecking ? '正在打开...' : '查看原文 →'}
                  </span>
                </button>
              ) : (
                <span className={styles.citationStaticTitle}>
                  <span className={styles.citationIndex}>{idx + 1}</span> {parsed.displayHeader}
                </span>
              )}

              <div className={styles.citationRightMeta}>
                <CitationRevisionBadges
                  isHistorical={ref.isHistorical}
                  sourceRevisionId={ref.sourceRevisionId}
                  commitSha={ref.commitSha}
                  resourceVersionId={ref.resourceVersionId}
                />
                {canOpen && onPreviewReference ? (
                  <button
                    type="button"
                    className={`${styles.citationPreviewBtn} ${isActivePreview ? styles.citationPreviewBtnActive : ''}`}
                    disabled={isPreviewing || isChecking}
                    data-testid={`preview-reference-${ref.id}`}
                    onClick={() => onPreviewReference(ref)}
                    title="在右侧原文栏直接查看本条引用片段"
                  >
                    {isPreviewing ? '加载中…' : isActivePreview ? '正在预览' : '同屏预览'}
                  </button>
                ) : null}
              </div>
            </div>

            {ref.excerptSummary ? (
              <p className={styles.citationExcerpt}>{ref.excerptSummary}</p>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
