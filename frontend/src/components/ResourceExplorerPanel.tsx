import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type { GetResourceOutlineParams, TraceResourceCallGraphParams } from '../api/platformApi';
import type {
  CallGraphDirection,
  ContextReadMode,
  ResourceCallGraphResponse,
  ResourceContextReadRequest,
  ResourceContextReadResponse,
  ResourceGrepRequest,
  ResourceGrepResponse,
  ResourceOutlineResponse,
  SourceRevisionItem,
} from '../api/types';
import pageStyles from '../pages/Pages.module.css';
import { formatReadableFilePath } from '../utils/citations';
import { formatFriendlyTime, shortSha } from '../utils/format';
import styles from './SourceEvolutionPanel.module.css';
import { EmptyState, ErrorAlert, LoadingSkeleton } from './StatusFeedback';

type ExplorerTab = 'outline' | 'context' | 'grep' | 'call-graph';

export interface ResourceExplorerPanelProps {
  resourceId: string;
  resourceDisplayName?: string;
  revisions: SourceRevisionItem[];
  initialRevisionId?: string | null;
  getOutline: (
    params: GetResourceOutlineParams,
    signal: AbortSignal
  ) => Promise<ResourceOutlineResponse>;
  readContext: (
    body: ResourceContextReadRequest,
    signal: AbortSignal
  ) => Promise<ResourceContextReadResponse>;
  grepText: (body: ResourceGrepRequest, signal: AbortSignal) => Promise<ResourceGrepResponse>;
  traceCallGraph: (
    params: TraceResourceCallGraphParams,
    signal: AbortSignal
  ) => Promise<ResourceCallGraphResponse>;
}

function formatRevisionChoice(rev: SourceRevisionItem): string {
  const idPart = rev.commitSha ? `@${shortSha(rev.commitSha, 7)}` : `版本 ${shortSha(rev.revisionId, 7)}`;
  const refPart = rev.branch || rev.tag ? ` (${rev.branch ?? rev.tag})` : '';
  const timePart = rev.importedAt ? ` · ${formatFriendlyTime(rev.importedAt)}` : '';
  return `${idPart}${refPart}${timePart}${rev.isCurrent ? ' · 当前版本' : ''}`;
}

export function ResourceExplorerPanel({
  resourceId,
  resourceDisplayName,
  revisions,
  initialRevisionId,
  getOutline,
  readContext,
  grepText,
  traceCallGraph,
}: ResourceExplorerPanelProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<ExplorerTab>('outline');
  const [selectedRevisionId, setSelectedRevisionId] = useState('');
  const [customRevisionId, setCustomRevisionId] = useState(initialRevisionId?.trim() ?? '');

  // Outline state
  const [outlinePath, setOutlinePath] = useState('');
  const [outlineMaxDepth, setOutlineMaxDepth] = useState(3);
  const [outlineStatus, setOutlineStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [outlineData, setOutlineData] = useState<ResourceOutlineResponse | null>(null);
  const [outlineError, setOutlineError] = useState<PlatformApiError | null>(null);

  // Context reader state
  const [ctxMode, setCtxMode] = useState<ContextReadMode>('range');
  const [ctxEvidenceId, setCtxEvidenceId] = useState('');
  const [ctxPath, setCtxPath] = useState('');
  const [ctxLineStart, setCtxLineStart] = useState('');
  const [ctxLineEnd, setCtxLineEnd] = useState('');
  const [ctxPageStart, setCtxPageStart] = useState('');
  const [ctxPageEnd, setCtxPageEnd] = useState('');
  const [ctxWindow, setCtxWindow] = useState(2);
  const [ctxStatus, setCtxStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [ctxData, setCtxData] = useState<ResourceContextReadResponse | null>(null);
  const [ctxError, setCtxError] = useState<PlatformApiError | null>(null);

  // Exact Grep state
  const [grepPattern, setGrepPattern] = useState('');
  const [grepPathGlob, setGrepPathGlob] = useState('');
  const [grepRegex, setGrepRegex] = useState(false);
  const [grepCaseSensitive, setGrepCaseSensitive] = useState(true);
  const [grepStatus, setGrepStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [grepData, setGrepData] = useState<ResourceGrepResponse | null>(null);
  const [grepError, setGrepError] = useState<PlatformApiError | null>(null);

  // Call graph state
  const [cgSymbol, setCgSymbol] = useState('');
  const [cgDirection, setCgDirection] = useState<CallGraphDirection>('both');
  const [cgMaxDepth, setCgMaxDepth] = useState(2);
  const [cgStatus, setCgStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [cgData, setCgData] = useState<ResourceCallGraphResponse | null>(null);
  const [cgError, setCgError] = useState<PlatformApiError | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    const targetRev = initialRevisionId?.trim() ?? '';
    setSelectedRevisionId('');
    setCustomRevisionId(targetRev);
    setOutlineStatus('idle');
    setOutlineData(null);
    setOutlineError(null);
    setCtxStatus('idle');
    setCtxData(null);
    setCtxError(null);
    setGrepStatus('idle');
    setGrepData(null);
    setGrepError(null);
    setCgStatus('idle');
    setCgData(null);
    setCgError(null);
  }, [resourceId, initialRevisionId]);

  useEffect(() => {
    const targetRev = initialRevisionId?.trim();
    if (!targetRev || revisions.length === 0) {
      return;
    }
    const matched = revisions.find((r) => r.revisionId === targetRev);
    if (matched) {
      setSelectedRevisionId(matched.revisionId);
      setCustomRevisionId('');
    }
  }, [initialRevisionId, revisions]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const effectiveRevisionId = customRevisionId.trim() || selectedRevisionId || undefined;

  const beginRequest = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    return controller;
  }, []);

  const handleLoadOutline = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const controller = beginRequest();
      setOutlineStatus('loading');
      setOutlineError(null);
      try {
        const res = await getOutline(
          {
            path: outlinePath.trim() || undefined,
            revisionId: effectiveRevisionId,
            maxDepth: outlineMaxDepth,
            limit: 80,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        setOutlineData(res);
        setOutlineStatus('ready');
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setOutlineError(toPlatformApiError(err));
        setOutlineStatus('error');
      }
    },
    [beginRequest, getOutline, outlinePath, effectiveRevisionId, outlineMaxDepth]
  );

  const executeContextRead = useCallback(
    async (body: ResourceContextReadRequest) => {
      const controller = beginRequest();
      setCtxStatus('loading');
      setCtxError(null);
      try {
        const res = await readContext(body, controller.signal);
        if (controller.signal.aborted) return;
        setCtxData(res);
        setCtxStatus('ready');
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setCtxError(toPlatformApiError(err));
        setCtxStatus('error');
      }
    },
    [beginRequest, readContext]
  );

  const handleReadContext = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const parsePositive = (raw: string): number | null => {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        const parsed = Number.parseInt(trimmed, 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      };
      await executeContextRead({
        mode: ctxMode,
        evidenceId: ctxEvidenceId.trim() || null,
        path: ctxPath.trim() || null,
        revisionId: effectiveRevisionId ?? null,
        lineStart: parsePositive(ctxLineStart),
        lineEnd: parsePositive(ctxLineEnd),
        pageStart: parsePositive(ctxPageStart),
        pageEnd: parsePositive(ctxPageEnd),
        window: ctxWindow,
        maxChars: 6000,
      });
    },
    [
      executeContextRead,
      ctxMode,
      ctxEvidenceId,
      ctxPath,
      effectiveRevisionId,
      ctxLineStart,
      ctxLineEnd,
      ctxPageStart,
      ctxPageEnd,
      ctxWindow,
    ]
  );

  const handleInspectEvidence = useCallback(
    (evidenceId: string) => {
      setActiveTab('context');
      setCtxMode('surrounding');
      setCtxEvidenceId(evidenceId);
      void executeContextRead({
        mode: 'surrounding',
        evidenceId,
        revisionId: effectiveRevisionId ?? null,
        window: 2,
        maxChars: 6000,
      });
    },
    [executeContextRead, effectiveRevisionId]
  );

  const handleRunGrep = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!grepPattern.trim()) return;
      const controller = beginRequest();
      setGrepStatus('loading');
      setGrepError(null);
      try {
        const res = await grepText(
          {
            pattern: grepPattern.trim(),
            regex: grepRegex,
            caseSensitive: grepCaseSensitive,
            pathGlob: grepPathGlob.trim() || null,
            revisionId: effectiveRevisionId ?? null,
            contextLines: 2,
            maxMatches: 30,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        setGrepData(res);
        setGrepStatus('ready');
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setGrepError(toPlatformApiError(err));
        setGrepStatus('error');
      }
    },
    [beginRequest, grepText, grepPattern, grepRegex, grepCaseSensitive, grepPathGlob, effectiveRevisionId]
  );

  const handleTraceCallGraph = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!cgSymbol.trim()) return;
      const controller = beginRequest();
      setCgStatus('loading');
      setCgError(null);
      try {
        const res = await traceCallGraph(
          {
            symbol: cgSymbol.trim(),
            revisionId: effectiveRevisionId,
            direction: cgDirection,
            maxDepth: cgMaxDepth,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        setCgData(res);
        setCgStatus('ready');
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setCgError(toPlatformApiError(err));
        setCgStatus('error');
      }
    },
    [beginRequest, traceCallGraph, cgSymbol, effectiveRevisionId, cgDirection, cgMaxDepth]
  );

  return (
    <section
      className={`${pageStyles.card} ${styles.section}`}
      aria-labelledby="resource-explorer-heading"
      data-testid="resource-explorer-panel"
    >
      <div className={pageStyles.pageHeader}>
        <div>
          <h2 id="resource-explorer-heading" className={pageStyles.cardTitle}>
            高级探索工具
          </h2>
          <p className={pageStyles.pageSubtitle}>
            浏览文档或代码大纲、按页码/行号精读上下文、全文精确搜索及追踪 Python 函数调用关系。
          </p>
        </div>
      </div>

      <div className={styles.diffControls}>
        <div className={pageStyles.field}>
          <label htmlFor="explorer-revision-select" className={pageStyles.label}>
            查看版本（默认当前版本）
          </label>
          <select
            id="explorer-revision-select"
            className={pageStyles.select}
            value={selectedRevisionId}
            onChange={(e) => setSelectedRevisionId(e.target.value)}
            data-testid="explorer-revision-select"
          >
            <option value="">当前版本</option>
            {revisions.map((rev) => (
              <option key={rev.revisionId} value={rev.revisionId}>
                {formatRevisionChoice(rev)}
              </option>
            ))}
          </select>
        </div>

        <div className={pageStyles.field}>
          <label htmlFor="explorer-custom-revision" className={pageStyles.label}>
            或输入指定 Commit / 版本前缀
          </label>
          <input
            id="explorer-custom-revision"
            type="text"
            className={`${pageStyles.input} ${pageStyles.mono}`}
            placeholder="留空则使用左侧选择"
            value={customRevisionId}
            onChange={(e) => setCustomRevisionId(e.target.value)}
            data-testid="explorer-custom-revision-input"
          />
        </div>
      </div>

      <div className={pageStyles.itemActions} role="tablist" aria-label="资源探索工具切换">
        {(
          [
            ['outline', '结构大纲'],
            ['context', '按页/行精读'],
            ['grep', '全文精确搜索'],
            ['call-graph', '函数调用图'],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            data-testid={`explorer-tab-${tabKey}`}
            className={activeTab === tabKey ? pageStyles.btnPrimary : pageStyles.btnSecondary}
            onClick={() => setActiveTab(tabKey)}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'outline' ? (
        <div className={styles.section} data-testid="explorer-panel-outline">
          <form className={styles.diffControls} onSubmit={handleLoadOutline}>
            <div className={pageStyles.field}>
              <label htmlFor="explorer-outline-path" className={pageStyles.label}>
                路径过滤（path，可选）
              </label>
              <input
                id="explorer-outline-path"
                type="text"
                className={`${pageStyles.input} ${pageStyles.mono}`}
                placeholder="例如：README.md 或 src/engine.py"
                value={outlinePath}
                onChange={(e) => setOutlinePath(e.target.value)}
              />
            </div>
            <div className={pageStyles.field}>
              <label htmlFor="explorer-outline-depth" className={pageStyles.label}>
                最大层级 (maxDepth)
              </label>
              <input
                id="explorer-outline-depth"
                type="number"
                min={1}
                max={6}
                className={pageStyles.input}
                value={outlineMaxDepth}
                onChange={(e) => setOutlineMaxDepth(Number(e.target.value) || 3)}
              />
            </div>
            <div>
              <button
                type="submit"
                className={pageStyles.btnPrimary}
                disabled={outlineStatus === 'loading'}
                data-testid="explorer-outline-submit"
              >
                {outlineStatus === 'loading' ? '加载大纲中...' : '加载文档大纲'}
              </button>
            </div>
          </form>

          {outlineStatus === 'loading' ? (
            <LoadingSkeleton label="正在解析文档与代码大纲..." rows={2} />
          ) : outlineStatus === 'error' && outlineError ? (
            <ErrorAlert error={outlineError} />
          ) : outlineData ? (
            outlineData.documents.length === 0 ? (
              <EmptyState title="未找到匹配的文档大纲" description="请放宽路径过滤或确认资源已同步。" />
            ) : (
              <div className={styles.section} data-testid="explorer-outline-result">
                <p className={pageStyles.hint}>共匹配 {outlineData.totalDocuments} 份文档。</p>
                {outlineData.documents.map((doc) => (
                  <article key={doc.documentId} className={styles.layerCard}>
                    <div className={styles.layerHeader}>
                      <h3 className={styles.layerTitle}>
                        <code className={pageStyles.mono}>
                          {resourceDisplayName
                            ? formatReadableFilePath(doc.relativePath, resourceDisplayName)
                            : doc.relativePath}
                        </code>
                      </h3>
                      <span className={pageStyles.hint}>
                        {doc.sourceKind}
                        {doc.pageCount ? ` · ${doc.pageCount} 页` : ''}
                        {doc.lineCount ? ` · ${doc.lineCount} 行` : ''}
                      </span>
                    </div>
                    {doc.entries.length === 0 ? (
                      <p className={pageStyles.hint}>该文件暂无结构化大纲节点。</p>
                    ) : (
                      <div className={pageStyles.tableWrap}>
                        <table className={pageStyles.table}>
                          <thead>
                            <tr>
                              <th scope="col">类型 / 层级</th>
                              <th scope="col">标题 / 符号</th>
                              <th scope="col">定位（行号 / 页码）</th>
                              <th scope="col">操作</th>
                            </tr>
                          </thead>
                          <tbody>
                            {doc.entries.map((entry) => (
                              <tr key={entry.structureId}>
                                <td>
                                  <code>{entry.kind}</code> · L{entry.level}
                                </td>
                                <td>
                                  <strong>{entry.title}</strong>
                                  {entry.qualname ? (
                                    <div className={`${pageStyles.hint} ${pageStyles.mono}`}>
                                      {entry.qualname}
                                    </div>
                                  ) : null}
                                </td>
                                <td className={pageStyles.mono}>
                                  {entry.page
                                    ? `p.${entry.page}`
                                    : entry.lineStart
                                      ? `L${entry.lineStart}${entry.lineEnd && entry.lineEnd !== entry.lineStart ? `-L${entry.lineEnd}` : ''}`
                                      : '—'}
                                </td>
                                <td>
                                  {entry.evidenceId ? (
                                    <button
                                      type="button"
                                      className={pageStyles.btnSecondary}
                                      onClick={() => handleInspectEvidence(entry.evidenceId!)}
                                    >
                                      展开上下文
                                    </button>
                                  ) : (
                                    <span className={pageStyles.hint}>—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )
          ) : null}
        </div>
      ) : null}

      {activeTab === 'context' ? (
        <div className={styles.section} data-testid="explorer-panel-context">
          <form className={styles.section} onSubmit={handleReadContext}>
            <div className={styles.diffControls}>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-mode" className={pageStyles.label}>
                  阅读模式 (mode)
                </label>
                <select
                  id="explorer-ctx-mode"
                  className={pageStyles.select}
                  value={ctxMode}
                  onChange={(e) => setCtxMode(e.target.value as ContextReadMode)}
                >
                  <option value="range">range · 指定行号 / PDF 页码范围</option>
                  <option value="surrounding">surrounding · 围绕 Evidence 展开邻块</option>
                  <option value="parent">parent · 展开 Evidence 所属父块</option>
                </select>
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-evidence" className={pageStyles.label}>
                  Evidence ID（parent / surrounding）
                </label>
                <input
                  id="explorer-ctx-evidence"
                  type="text"
                  className={`${pageStyles.input} ${pageStyles.mono}`}
                  placeholder="可选，可从大纲或 Grep 一键带入"
                  value={ctxEvidenceId}
                  onChange={(e) => setCtxEvidenceId(e.target.value)}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-path" className={pageStyles.label}>
                  文件路径（range 模式）
                </label>
                <input
                  id="explorer-ctx-path"
                  type="text"
                  className={`${pageStyles.input} ${pageStyles.mono}`}
                  placeholder="例如：src/engine.py 或 README.md"
                  value={ctxPath}
                  onChange={(e) => setCtxPath(e.target.value)}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-window" className={pageStyles.label}>
                  邻块窗口 (window)
                </label>
                <input
                  id="explorer-ctx-window"
                  type="number"
                  min={1}
                  max={5}
                  className={pageStyles.input}
                  value={ctxWindow}
                  onChange={(e) => setCtxWindow(Number(e.target.value) || 2)}
                />
              </div>
            </div>

            <div className={styles.diffControls}>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-ls" className={pageStyles.label}>
                  起始行 (lineStart)
                </label>
                <input
                  id="explorer-ctx-ls"
                  type="number"
                  min={1}
                  className={pageStyles.input}
                  value={ctxLineStart}
                  onChange={(e) => setCtxLineStart(e.target.value)}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-le" className={pageStyles.label}>
                  结束行 (lineEnd)
                </label>
                <input
                  id="explorer-ctx-le"
                  type="number"
                  min={1}
                  className={pageStyles.input}
                  value={ctxLineEnd}
                  onChange={(e) => setCtxLineEnd(e.target.value)}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-ps" className={pageStyles.label}>
                  PDF 起始页 (pageStart)
                </label>
                <input
                  id="explorer-ctx-ps"
                  type="number"
                  min={1}
                  className={pageStyles.input}
                  value={ctxPageStart}
                  onChange={(e) => setCtxPageStart(e.target.value)}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-ctx-pe" className={pageStyles.label}>
                  PDF 结束页 (pageEnd)
                </label>
                <input
                  id="explorer-ctx-pe"
                  type="number"
                  min={1}
                  className={pageStyles.input}
                  value={ctxPageEnd}
                  onChange={(e) => setCtxPageEnd(e.target.value)}
                />
              </div>
              <div>
                <button
                  type="submit"
                  className={pageStyles.btnPrimary}
                  disabled={ctxStatus === 'loading'}
                  data-testid="explorer-context-submit"
                >
                  {ctxStatus === 'loading' ? '读取上下文中...' : '读取上下文'}
                </button>
              </div>
            </div>
          </form>

          {ctxStatus === 'loading' ? (
            <LoadingSkeleton label="正在读取原始证据上下文..." rows={2} />
          ) : ctxStatus === 'error' && ctxError ? (
            <ErrorAlert error={ctxError} />
          ) : ctxData ? (
            <div className={styles.section} data-testid="explorer-context-result">
              <p className={pageStyles.hint}>
                模式：<code>{ctxData.mode}</code> · 文件：
                <code className={pageStyles.mono}>
                  {resourceDisplayName
                    ? formatReadableFilePath(ctxData.relativePath, resourceDisplayName)
                    : ctxData.relativePath}
                </code>
                {ctxData.truncated ? ' ·（已按字符预算截断）' : ''}
              </p>
              {ctxData.passages.length === 0 ? (
                <EmptyState title="未返回上下文片段" description="请核对路径、行号/页码或 Evidence ID。" />
              ) : (
                ctxData.passages.map((p, idx) => (
                  <article key={`${p.evidenceId ?? idx}`} className={styles.layerCard}>
                    <div className={styles.layerHeader}>
                      <code className={pageStyles.mono}>
                        {resourceDisplayName
                          ? formatReadableFilePath(p.relativePath, resourceDisplayName)
                          : p.relativePath}
                      </code>
                      <span className={pageStyles.hint}>
                        {p.evidenceId ? `evidence: ${p.evidenceId}` : 'range excerpt'}
                      </span>
                    </div>
                    <pre className={styles.hunkPre}>{p.text}</pre>
                  </article>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'grep' ? (
        <div className={styles.section} data-testid="explorer-panel-grep">
          <form className={styles.section} onSubmit={handleRunGrep}>
            <div className={styles.diffControls}>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-grep-pattern" className={pageStyles.label}>
                  精确搜索词或正则表达式 (pattern)
                </label>
                <input
                  id="explorer-grep-pattern"
                  type="text"
                  required
                  className={`${pageStyles.input} ${pageStyles.mono}`}
                  placeholder="例如：KW_MULTI_CORPUS 或 verify_token"
                  value={grepPattern}
                  onChange={(e) => setGrepPattern(e.target.value)}
                />
              </div>
              <div className={pageStyles.field}>
                <label htmlFor="explorer-grep-glob" className={pageStyles.label}>
                  路径通配符（pathGlob，可选）
                </label>
                <input
                  id="explorer-grep-glob"
                  type="text"
                  className={`${pageStyles.input} ${pageStyles.mono}`}
                  placeholder="例如：*.py 或 docs/*.md"
                  value={grepPathGlob}
                  onChange={(e) => setGrepPathGlob(e.target.value)}
                />
              </div>
              <div className={styles.checkboxGroup}>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={grepRegex}
                    onChange={(e) => setGrepRegex(e.target.checked)}
                  />
                  <span>正则模式</span>
                </label>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={grepCaseSensitive}
                    onChange={(e) => setGrepCaseSensitive(e.target.checked)}
                  />
                  <span>区分大小写</span>
                </label>
              </div>
              <div>
                <button
                  type="submit"
                  className={pageStyles.btnPrimary}
                  disabled={grepStatus === 'loading' || !grepPattern.trim()}
                  data-testid="explorer-grep-submit"
                >
                  {grepStatus === 'loading' ? '搜索中...' : '执行精确 Grep'}
                </button>
              </div>
            </div>
          </form>

          {grepStatus === 'loading' ? (
            <LoadingSkeleton label="正在执行精确字面/正则搜索..." rows={2} />
          ) : grepStatus === 'error' && grepError ? (
            <ErrorAlert error={grepError} />
          ) : grepData ? (
            grepData.matches.length === 0 ? (
              <EmptyState title="未命中匹配项" description={`未在目标版本中找到 "${grepData.pattern}"。`} />
            ) : (
              <div className={styles.section} data-testid="explorer-grep-result">
                <p className={pageStyles.hint}>
                  共命中 {grepData.totalMatches} 处{grepData.truncated ? '（已截断）' : ''}。
                </p>
                <div className={pageStyles.tableWrap}>
                  <table
                    className={`${pageStyles.table} ${styles.grepTable}`}
                    data-testid="explorer-grep-table"
                  >
                    <colgroup>
                      <col className={styles.grepLocationCol} />
                      <col className={styles.grepSnippetCol} />
                      <col className={styles.grepActionCol} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th scope="col" className={styles.grepLocationCol}>文件与行号</th>
                        <th scope="col" className={styles.grepSnippetCol}>命中代码 / 文本</th>
                        <th scope="col" className={styles.grepActionCol}>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grepData.matches.map((m, idx) => {
                        const displayPath = resourceDisplayName
                          ? formatReadableFilePath(m.relativePath, resourceDisplayName)
                          : m.relativePath;
                        return (
                          <tr key={`${m.documentId}-${m.lineNumber}-${idx}`}>
                            <td className={styles.grepLocationCell}>
                              <div className={styles.grepLocationPath}>
                                <span className={styles.grepPathName}>{displayPath}</span>
                                <span className={styles.grepLineTag}>:L{m.lineNumber}</span>
                              </div>
                              {m.revisionId ? (
                                <div className={pageStyles.hint}>rev: {shortSha(m.revisionId, 10)}</div>
                              ) : null}
                            </td>
                            <td className={styles.grepSnippetCell}>
                              <pre className={styles.hunkPre}>
                                {[...m.contextBefore, `> ${m.lineText}`, ...m.contextAfter].join('\n')}
                              </pre>
                            </td>
                            <td className={styles.grepActionCell}>
                              {m.evidenceId ? (
                                <button
                                  type="button"
                                  className={pageStyles.btnSecondary}
                                  onClick={() => handleInspectEvidence(m.evidenceId!)}
                                >
                                  查看上下文
                                </button>
                              ) : (
                                <span className={pageStyles.hint}>—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          ) : null}
        </div>
      ) : null}

      {activeTab === 'call-graph' ? (
        <div className={styles.section} data-testid="explorer-panel-call-graph">
          <form className={styles.diffControls} onSubmit={handleTraceCallGraph}>
            <div className={pageStyles.field}>
              <label htmlFor="explorer-cg-symbol" className={pageStyles.label}>
                目标函数 / 方法符号 (symbol)
              </label>
              <input
                id="explorer-cg-symbol"
                type="text"
                required
                className={`${pageStyles.input} ${pageStyles.mono}`}
                placeholder="例如：verify_token 或 AuthService.login"
                value={cgSymbol}
                onChange={(e) => setCgSymbol(e.target.value)}
              />
            </div>
            <div className={pageStyles.field}>
              <label htmlFor="explorer-cg-direction" className={pageStyles.label}>
                追踪方向 (direction)
              </label>
              <select
                id="explorer-cg-direction"
                className={pageStyles.select}
                value={cgDirection}
                onChange={(e) => setCgDirection(e.target.value as CallGraphDirection)}
              >
                <option value="both">both · 上游调用方 + 下游被调方</option>
                <option value="callers">callers · 仅上游调用方</option>
                <option value="callees">callees · 仅下游被调方</option>
              </select>
            </div>
            <div className={pageStyles.field}>
              <label htmlFor="explorer-cg-depth" className={pageStyles.label}>
                最大深度 (maxDepth)
              </label>
              <input
                id="explorer-cg-depth"
                type="number"
                min={1}
                max={4}
                className={pageStyles.input}
                value={cgMaxDepth}
                onChange={(e) => setCgMaxDepth(Number(e.target.value) || 2)}
              />
            </div>
            <div>
              <button
                type="submit"
                className={pageStyles.btnPrimary}
                disabled={cgStatus === 'loading' || !cgSymbol.trim()}
                data-testid="explorer-cg-submit"
              >
                {cgStatus === 'loading' ? '追踪中...' : '追踪调用图'}
              </button>
            </div>
          </form>

          {cgStatus === 'loading' ? (
            <LoadingSkeleton label="正在构建 Python 调用关系图..." rows={2} />
          ) : cgStatus === 'error' && cgError ? (
            <ErrorAlert error={cgError} />
          ) : cgData ? (
            <div className={styles.section} data-testid="explorer-cg-result">
              <p className={pageStyles.hint}>
                符号：<code className={pageStyles.mono}>{cgData.symbol}</code> · 上游调用方{' '}
                <strong>{cgData.callers.length}</strong> 条 · 下游被调方{' '}
                <strong>{cgData.callees.length}</strong> 条
              </p>
              {cgData.callers.length === 0 && cgData.callees.length === 0 ? (
                <EmptyState title="未找到调用关系" description="请检查符号名或在历史修订中重试。" />
              ) : (
                <div className={pageStyles.tableWrap}>
                  <table className={pageStyles.table}>
                    <thead>
                      <tr>
                        <th scope="col">方向</th>
                        <th scope="col">调用方 (caller)</th>
                        <th scope="col">被调方 (callee)</th>
                        <th scope="col">位置与深度</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...cgData.callers, ...cgData.callees].map((edge, idx) => (
                        <tr key={`${edge.direction}-${edge.caller}-${edge.callee}-${idx}`}>
                          <td>
                            <code>{edge.direction}</code>
                          </td>
                          <td className={pageStyles.mono}>{edge.caller}</td>
                          <td className={pageStyles.mono}>{edge.callee}</td>
                          <td className={pageStyles.mono}>
                            {edge.path}
                            {edge.lineStart ? `:L${edge.lineStart}` : ''} (d={edge.depth})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
