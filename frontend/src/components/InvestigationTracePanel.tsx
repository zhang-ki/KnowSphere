import React from 'react';
import type { IntentTraceItem, ResultReferenceItem, ToolTraceItem } from '../api/types';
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

const INTENT_HUMAN_LABELS: Record<string, string> = {
  CHITCHAT: '日常交流',
  SOURCE_DISCOVERY: '来源目录盘点',
  FACT_QA: '事实问答',
  DOCUMENT_SUMMARY: '文档内容总结',
  CODE_UNDERSTANDING: '代码理解',
  EXACT_LOOKUP: '精确文本查找',
  RELATION_ANALYSIS: '调用关系分析',
  VERSION_EVOLUTION: '版本对比',
  CONFLICT_ANALYSIS: '多源冲突分析',
  UNKNOWN: '通用问题分析',
};

function intentLabelForHuman(intent: string): string {
  return INTENT_HUMAN_LABELS[intent.toUpperCase()] ?? '通用问题分析';
}

function describeIntentForHuman(intentTrace: IntentTraceItem): string {
  if (intentTrace.fallbackTriggered) {
    return '采用通用检索与规划策略';
  }
  if (intentTrace.bypassRetrieval) {
    return '识别为日常交流，无需检索知识库原文';
  }
  const labels: string[] = [intentLabelForHuman(intentTrace.primaryIntent)];
  for (const sec of intentTrace.secondaryIntents ?? []) {
    const label = intentLabelForHuman(sec);
    if (!labels.includes(label)) {
      labels.push(label);
    }
  }
  const combined =
    labels.length === 1
      ? labels[0]
      : labels.length === 2
        ? `${labels[0]}与${labels[1]}`
        : `${labels.slice(0, -1).join('、')}与${labels[labels.length - 1]}`;
  const entities = (intentTrace.entities ?? []).filter((item) => item.trim().length > 0);
  if (entities.length > 0) {
    const preview = entities.slice(0, 3).join('、');
    return `识别为${combined}（关注：${preview}${entities.length > 3 ? ' 等' : ''}）`;
  }
  return `识别为${combined}`;
}

function describeExecutionTierForHuman(intentTrace: IntentTraceItem): string | null {
  if (intentTrace.bypassRetrieval) {
    return '直接回复';
  }
  switch ((intentTrace.executionTier ?? '').toUpperCase()) {
    case 'LIGHT':
      return '轻量检索策略';
    case 'STANDARD':
      return '标准检索策略';
    case 'DEEP':
      return '深度调查策略';
    default:
      return null;
  }
}

function formatIntentTechnicalSummary(intentTrace: IntentTraceItem): string[] {
  const lines: string[] = [];
  const secondary =
    intentTrace.secondaryIntents && intentTrace.secondaryIntents.length > 0
      ? ` + [${intentTrace.secondaryIntents.join(', ')}]`
      : '';
  lines.push(
    `intent=${intentTrace.primaryIntent}${secondary}` +
      (intentTrace.complexity ? ` · complexity=${intentTrace.complexity}` : '') +
      (intentTrace.executionTier ? ` · tier=${intentTrace.executionTier}` : '') +
      (intentTrace.taskMode ? ` · mode=${intentTrace.taskMode}` : '')
  );
  if (intentTrace.entities && intentTrace.entities.length > 0) {
    lines.push(`entities=[${intentTrace.entities.join(', ')}]`);
  }
  if (
    intentTrace.rewrittenQuery &&
    intentTrace.rewrittenQuery.trim() &&
    intentTrace.rewrittenQuery.trim() !== (intentTrace.originalQuery ?? '').trim()
  ) {
    lines.push(`rewrittenQuery=${intentTrace.rewrittenQuery}`);
  }
  if (intentTrace.suggestedTools && intentTrace.suggestedTools.length > 0) {
    lines.push(`suggestedTools=[${intentTrace.suggestedTools.join(', ')}]`);
  }
  if (intentTrace.actualTools && intentTrace.actualTools.length > 0) {
    lines.push(`actualTools=[${intentTrace.actualTools.join(', ')}]`);
  }
  if (intentTrace.budget) {
    const b = intentTrace.budget;
    const budgetParts: string[] = [];
    if (typeof b.maxSteps === 'number') budgetParts.push(`steps=${b.maxSteps}`);
    if (typeof b.maxToolCalls === 'number') budgetParts.push(`tools=${b.maxToolCalls}`);
    if (typeof b.maxLlmCalls === 'number') budgetParts.push(`llm=${b.maxLlmCalls}`);
    if (typeof b.maxTotalTokens === 'number') budgetParts.push(`tokens=${b.maxTotalTokens}`);
    if (budgetParts.length > 0) {
      lines.push(`budget: ${budgetParts.join(' · ')}`);
    }
  }
  const metrics: string[] = [];
  if (typeof intentTrace.elapsedMs === 'number') metrics.push(`elapsed=${intentTrace.elapsedMs}ms`);
  if (typeof intentTrace.inputTokens === 'number' || typeof intentTrace.outputTokens === 'number') {
    metrics.push(
      `tokens=${intentTrace.inputTokens ?? 0}in/${intentTrace.outputTokens ?? 0}out`
    );
  }
  if (intentTrace.model) metrics.push(`model=${intentTrace.model}`);
  if (intentTrace.fallbackTriggered) {
    metrics.push(`fallback=${intentTrace.fallbackReason ?? 'triggered'}`);
  }
  if (metrics.length > 0) {
    lines.push(metrics.join(' · '));
  }
  return lines;
}

export interface InvestigationTracePanelProps {
  references?: readonly ResultReferenceItem[] | null;
  toolTraces?: readonly ToolTraceItem[] | null;
  intentTrace?: IntentTraceItem | null;
  compact?: boolean;
  testId?: string;
}

export function InvestigationTracePanel({
  references,
  toolTraces,
  intentTrace,
  testId = 'investigation-tool-traces',
}: InvestigationTracePanelProps): React.ReactElement | null {
  const traces = toolTraces ?? [];
  if (traces.length === 0 && !intentTrace) {
    return null;
  }

  let retrievalCount = 0;
  let discoveryCount = 0;
  let evolutionCount = 0;
  let totalElapsedMs =
    typeof intentTrace?.elapsedMs === 'number' && Number.isFinite(intentTrace.elapsedMs)
      ? intentTrace.elapsedMs
      : 0;
  let totalNewEvidence = 0;

  for (const trace of traces) {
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

  const intentTierLabel = intentTrace ? describeExecutionTierForHuman(intentTrace) : null;
  const intentTechLines = intentTrace ? formatIntentTechnicalSummary(intentTrace) : [];

  return (
    <details className={styles.wrapper} data-testid={`${testId}-details`}>
      <summary className={styles.summaryToggle}>
        <span>
          {traces.length > 0 ? (
            <>
              查看调查过程（共 {traces.length} 步
              {totalNewEvidence > 0 ? ` · 核对 ${totalNewEvidence} 条依据` : ''}
              {elapsedSummary ? ` · 耗时 ${elapsedSummary}` : ''}）
            </>
          ) : (
            <>
              查看调查过程（理解问题
              {intentTierLabel ? ` · ${intentTierLabel}` : ''}
              {elapsedSummary ? ` · 耗时 ${elapsedSummary}` : ''}）
            </>
          )}
        </span>
      </summary>

      <div className={styles.panel} data-testid={testId}>
        <div className={styles.summaryRow}>
          {intentTrace ? (
            <span className={`${styles.metricPill} ${styles.catIntent}`}>
              理解问题{intentTierLabel ? ` · ${intentTierLabel}` : ''}
            </span>
          ) : null}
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
          {intentTrace ? (
            <li
              className={`${styles.traceStep} ${styles.traceStepIntent}`}
              data-testid="intent-trace-step"
            >
              <div className={styles.stepHeader}>
                <div className={styles.stepTitleGroup}>
                  <span className={styles.stepIndex} aria-hidden="true">
                    ✓
                  </span>
                  <span className={`${styles.metricPill} ${styles.catIntent}`}>理解问题</span>
                  <span>{describeIntentForHuman(intentTrace)}</span>
                </div>
                {intentTierLabel ? (
                  <span className={styles.stepOutcome}>{intentTierLabel}</span>
                ) : null}
              </div>
            </li>
          ) : null}
          {traces.map((trace, index) => {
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
          <summary className={styles.summaryToggle}>
            {intentTrace ? '技术详情（意图参数、预算与原始工具调用）' : '技术详情（原始工具调用参数）'}
          </summary>
          <div className={styles.rawList}>
            {intentTechLines.map((line, idx) => (
              <div key={`intent-raw-${idx}`} className={styles.rawStep}>
                [intent] {line}
              </div>
            ))}
            {traces.map((trace, index) => {
              const stepNumber = typeof trace.step === 'number' ? trace.step : index + 1;
              const argsPreview = formatTraceArguments(trace.arguments);
              return (
                <div key={`raw-${stepNumber}-${index}`} className={styles.rawStep}>
                  #{stepNumber} {trace.toolName}
                  {typeof trace.elapsedMs === 'number' ? ` (${trace.elapsedMs}ms)` : ''}
                  {trace.errorCode ? ` [error=${trace.errorCode}]` : ''}
                  {argsPreview ? ` — ${argsPreview}` : ''}
                  {trace.retrievalCandidates?.map((hit) => {
                    const ref = references?.find((item) => item.id === hit.referenceId);
                    if (!ref) return null;
                    const ranks = Object.entries(hit.channels)
                      .map(([name, rank]) => `${name} #${rank}`).join(' · ');
                    return (
                      <div key={hit.referenceId}>
                        {ref.displayLabel} · {hit.neighbor ? '邻近片段，锚点' : '命中'} #{hit.rank}
                        {ranks && ` · ${ranks}`}
                        {typeof hit.rerankScore === 'number' && ` · 精排分数 ${hit.rerankScore.toFixed(6)}`}
                      </div>
                    );
                  })}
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
  knowledgeBaseNames?: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
  testId?: string;
}

function resolveKnowledgeBaseName(
  knowledgeBaseNames: CitationSourceListProps['knowledgeBaseNames'],
  knowledgeBaseId: string | null | undefined
): string | null {
  if (!knowledgeBaseId || !knowledgeBaseNames) {
    return null;
  }
  if (knowledgeBaseNames instanceof Map) {
    return knowledgeBaseNames.get(knowledgeBaseId) ?? null;
  }
  return (knowledgeBaseNames as Readonly<Record<string, string>>)[knowledgeBaseId] ?? null;
}

export function CitationSourceList({
  references,
  checkingRefId,
  onOpenReference,
  previewingRefId = null,
  activePreviewRefId = null,
  onPreviewReference,
  knowledgeBaseNames,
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
        const kbName = resolveKnowledgeBaseName(knowledgeBaseNames, ref.knowledgeBaseId);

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
                {kbName ? (
                  <span
                    className={styles.kbPill}
                    data-testid={`citation-kb-badge-${ref.id}`}
                    title={`所属知识库：${kbName}`}
                  >
                    {kbName}
                  </span>
                ) : null}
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
