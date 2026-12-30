import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { InvestigationTracePanel } from '../components/InvestigationTracePanel';
import { AppRoutes } from '../App';
import { type MockPersonaId, MockPlatformStore } from '../api/mockServer';
import type { Task, ToolTraceItem } from '../api/types';
import { AppProvider } from '../context/AppContext';

it('显示可核验的引用排名并略过未关联的候选', () => {
  const hit = { referenceId: 'r1', rank: 2, neighbor: true, channels: { dense: 24 }, rerankScore: 0.85 };
  render(<InvestigationTracePanel
    references={[{ id: 'r1', displayLabel: 'Guide' } as import('../api/types').ResultReferenceItem]}
    toolTraces={[{ toolName: 'dense', retrievalCandidates: [hit, { ...hit, rank: 9, referenceId: 'orphan' }] }]}
  />);
  expect(screen.getByText(/Guide · 邻近片段，锚点 #2 · dense #24 · 精排分数 0.850000/)).toBeInTheDocument();
  expect(screen.queryByText(/锚点 #9/)).toBeNull();
});

const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';
const RES_GIT_ID = '66666666-6666-4666-8666-666666666603';
const SESSION_TEAM_ID = '88888888-8888-4888-8888-888888888801';

function renderApp(
  initialRoute: string,
  options?: {
    persona?: MockPersonaId;
    store?: MockPlatformStore;
    customFetch?: typeof globalThis.fetch;
  }
) {
  const store = options?.store ?? new MockPlatformStore();
  return {
    store,
    ...render(
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppProvider
          initialMode="mock"
          initialPersona={options?.persona ?? 'alice'}
          mockStore={store}
          customFetch={options?.customFetch}
        >
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    ),
  };
}

const ALL_13_TOOL_TRACES: ToolTraceItem[] = [
  { step: 1, turn: 1, toolName: 'list_sources', arguments: { limit: 20 }, hitCount: 3, newEvidenceCount: 0, elapsedMs: 18 },
  { step: 2, turn: 1, toolName: 'get_document_outline', arguments: { path: 'src/engine/conv.py' }, hitCount: 5, newEvidenceCount: 1, elapsedMs: 22 },
  { step: 3, turn: 2, toolName: 'read_context', arguments: { mode: 'surrounding', path: 'src/engine/conv.py' }, hitCount: 2, newEvidenceCount: 2, elapsedMs: 31 },
  { step: 4, turn: 2, toolName: 'grep_text', arguments: { pattern: 'winograd_conv2d', case_sensitive: true }, hitCount: 4, newEvidenceCount: 1, elapsedMs: 15 },
  { step: 5, turn: 3, toolName: 'list_source_revisions', arguments: { source_id: 'kw-src-6603' }, hitCount: 2, newEvidenceCount: 0, elapsedMs: 19 },
  { step: 6, turn: 3, toolName: 'diff_versions', arguments: { from_revision_id: 'rev-git-0001', to_revision_id: 'rev-git-0002' }, hitCount: 2, newEvidenceCount: 3, elapsedMs: 85 },
  { step: 7, turn: 4, toolName: 'trace_call_graph', arguments: { symbol: 'Conv2d.forward', direction: 'both', max_depth: 2 }, hitCount: 2, newEvidenceCount: 1, elapsedMs: 44 },
  { step: 8, turn: 4, toolName: 'bm25', arguments: { query: 'Conv2d forward winograd' }, hitCount: 6, newEvidenceCount: 1, elapsedMs: 28 },
  { step: 9, turn: 5, toolName: 'dense', arguments: { query: 'fast 3x3 convolution path' }, hitCount: 5, newEvidenceCount: 1, elapsedMs: 65 },
  { step: 10, turn: 5, toolName: 'symbol', arguments: { query: 'Conv2d.forward' }, hitCount: 2, newEvidenceCount: 0, elapsedMs: 14 },
  { step: 11, turn: 5, toolName: 'entity', arguments: { query: 'Winograd' }, hitCount: 2, newEvidenceCount: 0, elapsedMs: 17 },
  { step: 12, turn: 6, toolName: 'graph', arguments: { query: 'ResNetBlock -> Conv2d' }, hitCount: 3, newEvidenceCount: 1, elapsedMs: 52 },
  { step: 13, turn: 6, toolName: 'hybrid', arguments: { query: 'Winograd compatibility impact' }, hitCount: 8, newEvidenceCount: 2, elapsedMs: 91, stopReason: 'sufficient_evidence' },
];

describe('KW Sync: GitHub Registration/Refresh, Revisions & 5-Layer Diff, 13-Tool Trace & Historical Citations', () => {
  it('registers a GitHub repository via modal and triggers one-click refresh from KB table', async () => {
    const user = userEvent.setup();
    renderApp(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`);

    expect(await screen.findByTestId(`kb-detail-${KB_RESEARCH_ID}`)).toBeInTheDocument();

    await user.click(screen.getByTestId('open-register-source-modal-btn'));
    const modal = await screen.findByTestId('register-source-modal');

    await user.selectOptions(within(modal).getByLabelText('导入类型'), 'GIT_REPOSITORY');
    fireEvent.change(within(modal).getByLabelText('资料名称'), {
      target: { value: 'KnowSphere 引擎仓库' },
    });
    fireEvent.change(within(modal).getByLabelText(/仓库地址/), {
      target: { value: 'https://github.com/knowsphere/engine-core' },
    });
    await user.selectOptions(within(modal).getByLabelText('跟踪方式'), 'tag');
    fireEvent.change(within(modal).getByLabelText(/分支 \/ 标签 \/ Commit/), {
      target: { value: 'v2.1.0' },
    });
    expect(within(modal).queryByLabelText(/这是私有仓库/)).not.toBeInTheDocument();
    await user.click(within(modal).getByRole('button', { name: '导入并建立索引' }));

    const notice = await screen.findByTestId('resource-action-notice');
    expect(notice).toHaveTextContent('已导入代码仓库「KnowSphere 引擎仓库」');

    const newRepoLink = await screen.findByRole('link', { name: 'KnowSphere 引擎仓库' });
    const newRepoRow = newRepoLink.closest('tr') as HTMLTableRowElement;
    expect(newRepoRow).toHaveTextContent('可以提问');

    // Trigger refresh from row action menu
    await user.click(within(newRepoRow).getByRole('button', { name: /更多操作：KnowSphere 引擎仓库/ }));
    await user.click(within(newRepoRow).getByRole('menuitem', { name: '刷新仓库' }));
    await waitFor(() => {
      expect(screen.getByTestId('resource-action-notice')).toHaveTextContent('KnowSphere 引擎仓库');
    });
  });

  it('displays SourceRevision history on Diff tab, refreshes GitHub repo, and renders 5-layer Version Diff & Impact Analysis', async () => {
    const user = userEvent.setup();
    renderApp(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_GIT_ID}`
    );

    expect(await screen.findByTestId(`resource-detail-${RES_GIT_ID}`)).toBeInTheDocument();

    // Switch to 对比 tab
    await user.click(screen.getByTestId('resource-tab-diff'));

    const revTable = await screen.findByTestId('source-revisions-table');
    expect(revTable).toHaveTextContent('@e4f9a12');
    expect(revTable).toHaveTextContent('@a1b2c3d');
    expect(screen.getByTestId('revision-current-badge')).toHaveTextContent('当前版本');

    // Click Refresh button in header -> creates a new revision and updates table
    await user.click(screen.getByTestId('resource-refresh-git-btn'));
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('仓库已同步到最新提交');
    await waitFor(() => {
      expect(screen.getAllByTestId(/^source-revision-row-/)).toHaveLength(3);
    });

    // Enable LLM semantic summary & run 5-layer diff
    await user.click(screen.getByLabelText('启用 AI 语义变更总结'));
    await user.click(screen.getByRole('button', { name: '开始版本对比' }));

    const diffReport = await screen.findByTestId('version-diff-report');
    expect(diffReport).toBeInTheDocument();

    // Layer 5: Semantic summary
    const semanticLayer = screen.getByTestId('diff-layer-semantic');
    expect(semanticLayer).toHaveTextContent('LLM 语义总结');
    expect(semanticLayer).toHaveTextContent('Conv2d.forward 引入可选 Winograd 卷积加速路径');
    expect(semanticLayer).toHaveTextContent('兼容性风险');

    // Layer 1: File diffs
    const filesLayer = screen.getByTestId('diff-layer-files');
    expect(filesLayer).toHaveTextContent('src/engine/conv.py');
    expect(filesLayer).toHaveTextContent('src/engine/winograd.py');

    // Layer 3: Python AST changes
    const astLayer = screen.getByTestId('diff-layer-ast');
    expect(astLayer).toHaveTextContent('Conv2d.forward');
    expect(astLayer).toHaveTextContent('def Conv2d.forward(self, x, use_winograd: bool = True)');
    expect(astLayer).toHaveTextContent('winograd_conv2d');

    // Layer 4: Call-graph changes
    const callsLayer = screen.getByTestId('diff-layer-calls');
    expect(callsLayer).toHaveTextContent('winograd.winograd_conv2d');

    // Impact Analysis
    const impactLayer = screen.getByTestId('diff-impact-analysis');
    expect(impactLayer).toHaveTextContent('src/models/resnet.py');
    expect(impactLayer).toHaveTextContent('ResNetBlock.forward');
    expect(impactLayer).toHaveTextContent('Conv2d.forward->winograd.winograd_conv2d');

    // Layer 2: Text diff hunks
    const hunksLayer = screen.getByTestId('diff-layer-hunks');
    expect(hunksLayer).toHaveTextContent('if use_winograd and can_use_winograd(x):');
  });

  it('renders plain-language investigation process, 13 tool technical details, dual-version historical citations, and catalog-only answers', async () => {
    const store = new MockPlatformStore();
    const kwTaskId = '99999999-9999-4999-8999-999999999988';
    const catalogTaskId = '99999999-9999-4999-8999-999999999989';

    const kwTask: Task = {
      id: kwTaskId,
      spaceId: SPACE_TEAM_ID,
      sessionId: SESSION_TEAM_ID,
      submittedBy: '11111111-1111-4111-8111-111111111101',
      operation: 'INVESTIGATION',
      knowledgeBaseIds: [KB_RESEARCH_ID],
      input: { question: '对比 v1.1.0 与 v1.2.0 中 Conv2d.forward 的演化与调用链影响' },
      status: 'SUCCEEDED',
      executionMode: 'KNOWLEDGEWEAVER',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc88',
      links: {
        self: `/api/v1/tasks/${kwTaskId}`,
        events: `/api/v1/tasks/${kwTaskId}/events`,
      },
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa88',
        resultType: 'INVESTIGATION_REPORT',
        title: 'Conv2d.forward 跨版本演化调查报告',
        summary: '在 v1.2.0 中 Conv2d.forward 新增了 Winograd 加速分支，上游 ResNetBlock.forward 保持兼容。',
        statusDetail: 'ANSWERED',
        unansweredItems: [],
        references: [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb81',
            referenceType: 'EVIDENCE_SUMMARY',
            knowledgeBaseId: KB_RESEARCH_ID,
            resourceId: RES_GIT_ID,
            resourceVersionId: null,
            displayLabel: '示例参考代码仓库 (v1.1.0)',
            excerptSummary: 'def forward(self, x): return self._direct_conv(x)',
            locatorHint: 'src/engine/conv.py#L25-L27@a1b2c3d4',
            opaqueRef: 'kw:evidence:gen-1:ev-hist-001',
            authorizationRequired: true,
            isHistorical: true,
            sourceRevisionId: 'rev-git-0001',
            commitSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
          },
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb82',
            referenceType: 'EVIDENCE_SUMMARY',
            knowledgeBaseId: KB_RESEARCH_ID,
            resourceId: RES_GIT_ID,
            resourceVersionId: null,
            displayLabel: '示例参考代码仓库 (v1.2.0)',
            excerptSummary: 'def forward(self, x, use_winograd: bool = True): ...',
            locatorHint: 'src/engine/conv.py#L25-L31@e4f9a12b',
            opaqueRef: 'kw:evidence:gen-2:ev-curr-001',
            authorizationRequired: true,
            isHistorical: false,
            sourceRevisionId: 'rev-git-0002',
            commitSha: 'e4f9a12b88c3d0194f72c3a4b5d6e7f8091a2b3c',
          },
        ],
        storageRef: null,
        createdAt: '2026-11-22T12:00:00Z',
        toolTraces: ALL_13_TOOL_TRACES,
      },
      error: null,
      createdAt: '2026-11-22T11:59:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
      finishedAt: '2026-11-22T12:00:00Z',
    };
    store.seedTask(kwTask);

    const catalogTask: Task = {
      ...kwTask,
      id: catalogTaskId,
      sessionId: null,
      operation: 'QNA',
      input: { question: '当前知识库包含哪些来源？' },
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa89',
        resultType: 'ANSWER_SUMMARY',
        title: '知识源目录概览',
        summary: '当前知识库共有 3 个活跃来源。',
        statusDetail: 'ANSWERED',
        unansweredItems: [],
        references: [],
        storageRef: null,
        createdAt: '2026-11-22T12:05:00Z',
        toolTraces: [ALL_13_TOOL_TRACES[0]!],
      },
    };
    store.seedTask(catalogTask);

    const user = userEvent.setup();
    const view1 = renderApp(`/spaces/${SPACE_TEAM_ID}/tasks/${kwTaskId}`, { store });

    expect(await screen.findByTestId(`task-detail-${kwTaskId}`)).toBeInTheDocument();

    // Investigation process drawer is present with human-readable steps + nested technical tool names
    const traceDetails = screen.getByTestId('investigation-tool-traces-details');
    expect(traceDetails).toHaveTextContent('查看调查过程');
    expect(traceDetails).toHaveTextContent('13 步');
    const tracePanel = screen.getByTestId('investigation-tool-traces');
    for (const trace of ALL_13_TOOL_TRACES) {
      expect(tracePanel).toHaveTextContent(trace.toolName);
    }

    // Verify human-readable dual-version historical & current citations
    const histRef = screen.getByTestId('result-reference-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb81');
    expect(histRef).toHaveTextContent('conv.py · 历史版本 @a1b2c3d · 第 25–27 行');

    const currRef = screen.getByTestId('result-reference-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb82');
    expect(currRef).toHaveTextContent('conv.py · @e4f9a12 · 第 25–31 行');

    // Authorized click on historical citation navigates to ResourceDetailPage on 内容 tab with target banner
    await user.click(within(histRef).getByRole('button'));
    expect(await screen.findByTestId(`resource-detail-${RES_GIT_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId('citation-target-banner')).toHaveTextContent('第 25–27 行');
    view1.unmount();

    // Catalog-only task renders cleanly with empty references hint
    const view2 = renderApp(`/spaces/${SPACE_TEAM_ID}/tasks/${catalogTaskId}`, { store });
    expect(await screen.findByTestId(`task-detail-${catalogTaskId}`)).toBeInTheDocument();
    expect(screen.getByTestId('task-result-projection')).toHaveTextContent(
      '基于资料目录或元信息汇总'
    );
    view2.unmount();

    // SessionDetailPage renders inline trace & historical citation
    renderApp(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });
    const sessionRow = await screen.findByTestId(`task-row-${kwTaskId}`);
    expect(sessionRow).toHaveTextContent('查看调查过程');
    expect(sessionRow).toHaveTextContent('conv.py · 历史版本 @a1b2c3d · 第 25–27 行');
  });

  it('renders ResourceExplorerPanel (outline, context, grep, call-graph) and revision date/pagination controls on ResourceDetailPage tabs', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();

    renderApp(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_GIT_ID}`, {
      store,
    });

    expect(await screen.findByTestId(`resource-detail-${RES_GIT_ID}`)).toBeInTheDocument();

    // Diff tab: revision filter & pagination
    await user.click(screen.getByTestId('resource-tab-diff'));
    expect(await screen.findByTestId('revision-filter-form')).toBeInTheDocument();
    expect(await screen.findByTestId('revision-pagination-bar')).toBeInTheDocument();

    await user.type(screen.getByLabelText('起始日期'), '2026-01-01');
    await user.click(screen.getByTestId('revision-filter-submit'));
    expect(await screen.findByTestId('source-revisions-table')).toBeInTheDocument();

    // Explore tab: Outline, Grep, Call Graph, Context Read
    await user.click(screen.getByTestId('resource-tab-explore'));
    const explorer = await screen.findByTestId('resource-explorer-panel');
    expect(explorer).toBeInTheDocument();
    await user.click(screen.getByTestId('explorer-outline-submit'));
    expect(await screen.findByTestId('explorer-outline-result')).toBeInTheDocument();

    await user.click(screen.getByTestId('explorer-tab-grep'));
    await user.type(screen.getByLabelText('精确搜索词或正则表达式 (pattern)'), 'verify');
    await user.click(screen.getByTestId('explorer-grep-submit'));
    expect(await screen.findByTestId('explorer-grep-result')).toBeInTheDocument();

    await user.click(screen.getByTestId('explorer-tab-call-graph'));
    await user.type(screen.getByLabelText('目标函数 / 方法符号 (symbol)'), 'verify_token');
    await user.click(screen.getByTestId('explorer-cg-submit'));
    expect(await screen.findByTestId('explorer-cg-result')).toBeInTheDocument();

    await user.click(screen.getByTestId('explorer-tab-context'));
    await user.type(screen.getByLabelText('文件路径（range 模式）'), 'src/auth.py');
    await user.click(screen.getByTestId('explorer-context-submit'));
    expect(await screen.findByTestId('explorer-context-result')).toBeInTheDocument();
  });

  it('automatically polls GitHub resource from SYNC_PENDING until terminal SYNCED state', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let getResourceCountAfterRefresh = 0;
    let refreshTriggered = false;

    const pollingFetch: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === `/api/v1/resources/${RES_GIT_ID}/refresh` && req.method === 'POST') {
        refreshTriggered = true;
        const orig = await baseFetch(req);
        const data = (await orig.json()) as Record<string, unknown>;
        return new Response(
          JSON.stringify({ ...data, syncStatus: 'SYNC_PENDING', jobState: 'running' }),
          { status: 202, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.pathname === `/api/v1/resources/${RES_GIT_ID}` && req.method === 'GET' && refreshTriggered) {
        getResourceCountAfterRefresh += 1;
        const orig = await baseFetch(req);
        const data = (await orig.json()) as Record<string, unknown>;
        const nextSyncStatus = getResourceCountAfterRefresh <= 1 ? 'SYNC_PENDING' : 'SYNCED';
        return new Response(
          JSON.stringify({ ...data, agentSyncStatus: nextSyncStatus }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderApp(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_GIT_ID}`, {
      customFetch: pollingFetch,
    });

    expect(await screen.findByTestId(`resource-detail-${RES_GIT_ID}`)).toBeInTheDocument();
    await user.click(screen.getByTestId('resource-refresh-git-btn'));

    // Banner appears while tracking SYNC_PENDING
    expect(await screen.findByTestId('resource-sync-polling-banner')).toBeInTheDocument();

    // Poller detects transition to SYNCED after ~2s and updates notice banner
    expect(
      await screen.findByText(/索引已建立，现在可以针对此资料提问/, {}, { timeout: 8000 })
    ).toBeInTheDocument();
  }, 12000);

  it('distinguishes QUEUED (等待处理/等待更新) from INDEXING (正在索引/正在更新索引) and auto-updates to SYNCED', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let pollCalls = 0;
    let refreshTriggered = false;

    const stagedFetch: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === `/api/v1/resources/${RES_GIT_ID}/refresh` && req.method === 'POST') {
        refreshTriggered = true;
        const orig = await baseFetch(req);
        const data = (await orig.json()) as Record<string, unknown>;
        return new Response(
          JSON.stringify({ ...data, syncStatus: 'SYNC_PENDING', jobState: 'queued' }),
          { status: 202, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.pathname === `/api/v1/resources/${RES_GIT_ID}` && req.method === 'GET' && refreshTriggered) {
        pollCalls += 1;
        const orig = await baseFetch(req);
        const data = (await orig.json()) as Record<string, unknown>;
        if (pollCalls === 1) {
          return new Response(
            JSON.stringify({ ...data, agentSyncStatus: 'SYNC_PENDING', syncStage: 'QUEUED' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (pollCalls === 2) {
          return new Response(
            JSON.stringify({ ...data, agentSyncStatus: 'SYNC_PENDING', syncStage: 'INDEXING' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ ...data, agentSyncStatus: 'SYNCED', syncStage: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderApp(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_GIT_ID}`, {
      customFetch: stagedFetch,
    });

    expect(await screen.findByTestId(`resource-detail-${RES_GIT_ID}`)).toBeInTheDocument();
    await user.click(screen.getByTestId('resource-refresh-git-btn'));

    // Starts in QUEUED stage with queued banner & badge
    const pollingBanner = await screen.findByTestId('resource-sync-polling-banner');
    expect(pollingBanner).toHaveTextContent('正在排队等待');
    expect(document.querySelector('[data-sync-stage="QUEUED"]')).not.toBeNull();

    // Transitions to INDEXING stage
    await screen.findByText(/正在更新索引，更新完成前仍可使用上一版提问/, {}, { timeout: 6000 });
    expect(document.querySelector('[data-sync-stage="INDEXING"]')).not.toBeNull();

    // Finally completes to SYNCED automatically
    expect(
      await screen.findByText(/索引已建立，现在可以针对此资料提问/, {}, { timeout: 8000 })
    ).toBeInTheDocument();
  }, 15000);

  it('expands single-line Markdown heading outline clicks to full section range while preserving heading anchor', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const capturedContextBodies: Array<Record<string, unknown>> = [];

    const outlineSectionFetch: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === `/api/v1/resources/${RES_GIT_ID}` && req.method === 'GET') {
        const orig = await baseFetch(req);
        const data = (await orig.json()) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            ...data,
            type: 'FILE',
            displayName: 'team_brief.md',
            agentSyncStatus: 'SYNCED',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.pathname === `/api/v1/resources/${RES_GIT_ID}/outline` && req.method === 'GET') {
        return new Response(
          JSON.stringify({
            totalDocuments: 1,
            documents: [
              {
                sourceId: 'src-md-brief',
                sourceName: 'team_brief.md',
                sourceKind: 'markdown',
                documentId: 'doc-md-brief',
                relativePath: 'team_brief.md',
                pageCount: null,
                lineCount: 4,
                entries: [
                  {
                    structureId: 'heading-1',
                    kind: 'markdown_heading',
                    title: 'Team Harbor SOP',
                    level: 1,
                    qualname: null,
                    page: null,
                    lineStart: 1,
                    lineEnd: 1,
                    evidenceId: 'ev-heading-1',
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.pathname === `/api/v1/resources/${RES_GIT_ID}/context/read` && req.method === 'POST') {
        const body = (await req.clone().json()) as Record<string, unknown>;
        capturedContextBodies.push(body);
        return new Response(
          JSON.stringify({
            mode: 'range',
            sourceId: 'src-md-brief',
            sourceName: 'team_brief.md',
            relativePath: 'team_brief.md',
            revisionId: null,
            commitSha: null,
            isHistorical: false,
            anchorEvidenceId: 'ev-heading-1',
            truncated: false,
            passages: [
              {
                chunkId: 'chk-1',
                evidenceId: 'ev-heading-1',
                sourceId: 'src-md-brief',
                sourceName: 'team_brief.md',
                relativePath: 'team_brief.md',
                isParent: false,
                locator: { kind: 'markdown', path: 'team_brief.md', line_start: 1, line_end: 1 },
                text: '# Team Harbor SOP',
              },
              {
                chunkId: 'chk-2',
                evidenceId: 'ev-body-1',
                sourceId: 'src-md-brief',
                sourceName: 'team_brief.md',
                relativePath: 'team_brief.md',
                isParent: false,
                locator: { kind: 'markdown', path: 'team_brief.md', line_start: 3, line_end: 4 },
                text: 'Team emergency radio channel is VHF-16.\nAuthorized team dock code is DOCK-884.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderApp(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_GIT_ID}`, {
      customFetch: outlineSectionFetch,
    });

    expect(await screen.findByText('Team Harbor SOP')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '阅读片段' }));

    const viewer = await screen.findByTestId('citation-target-content');
    expect(viewer).toHaveTextContent('Team Harbor SOP · 第 1 行（小节第 1–4 行）');
    expect(viewer).toHaveTextContent('VHF-16');
    expect(viewer).toHaveTextContent('DOCK-884');
    expect(capturedContextBodies).toContainEqual(
      expect.objectContaining({
        mode: 'range',
        path: 'team_brief.md',
        lineStart: 1,
        lineEnd: 4,
      })
    );
  });

  it('renders explicit intent step in natural Chinese, hides raw enums/budgets in technical details, and handles CHITCHAT & fallback traces', async () => {
    const store = new MockPlatformStore();
    const intentTaskId = '99999999-9999-4999-8999-999999999991';
    const chitchatTaskId = '99999999-9999-4999-8999-999999999992';
    const fallbackTaskId = '99999999-9999-4999-8999-999999999993';

    store.seedTask({
      id: intentTaskId,
      spaceId: SPACE_TEAM_ID,
      sessionId: SESSION_TEAM_ID,
      submittedBy: '11111111-1111-4111-8111-111111111101',
      operation: 'INVESTIGATION',
      knowledgeBaseIds: [KB_RESEARCH_ID],
      input: { question: '对比 Conv2d 最近三个版本的变化并分析调用影响' },
      status: 'SUCCEEDED',
      executionMode: 'KNOWLEDGEWEAVER',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc91',
      links: {
        self: `/api/v1/tasks/${intentTaskId}`,
        events: `/api/v1/tasks/${intentTaskId}/events`,
      },
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa91',
        resultType: 'INVESTIGATION_REPORT',
        title: 'Conv2d 跨版本调查',
        summary: '已完成最近三个版本变化与调用方分析。',
        statusDetail: 'ANSWERED',
        unansweredItems: [],
        references: [],
        storageRef: null,
        createdAt: '2026-12-23T10:00:00Z',
        toolTraces: [ALL_13_TOOL_TRACES[4]!, ALL_13_TOOL_TRACES[5]!, ALL_13_TOOL_TRACES[6]!],
        intentTrace: {
          primaryIntent: 'VERSION_EVOLUTION',
          secondaryIntents: ['RELATION_ANALYSIS'],
          entities: ['Conv2d'],
          originalQuery: '对比它最近三个版本的变化并分析调用影响',
          rewrittenQuery: '对比 Conv2d 最近三个版本的变化并分析调用影响',
          requiresContext: true,
          requiresRetrieval: true,
          complexity: 'HIGH',
          executionTier: 'DEEP',
          taskMode: 'INVESTIGATION',
          bypassRetrieval: false,
          useConversationMemory: true,
          suggestedTools: ['list_source_revisions', 'diff_versions', 'trace_call_graph'],
          actualTools: ['list_source_revisions', 'diff_versions', 'trace_call_graph'],
          fallbackTriggered: false,
          fallbackReason: null,
          elapsedMs: 185,
          inputTokens: 310,
          outputTokens: 95,
          model: 'qwen-plus',
          budget: {
            maxSteps: 12,
            maxToolCalls: 12,
            maxLlmCalls: 16,
            maxTotalTokens: 96000,
          },
        },
      },
      error: null,
      createdAt: '2026-12-23T09:59:50Z',
      updatedAt: '2026-12-23T10:00:00Z',
      finishedAt: '2026-12-23T10:00:00Z',
    });

    store.seedTask({
      id: chitchatTaskId,
      spaceId: SPACE_TEAM_ID,
      sessionId: null,
      submittedBy: '11111111-1111-4111-8111-111111111101',
      operation: 'QNA',
      knowledgeBaseIds: [KB_RESEARCH_ID],
      input: { question: '你好' },
      status: 'SUCCEEDED',
      executionMode: 'KNOWLEDGEWEAVER',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc92',
      links: {
        self: `/api/v1/tasks/${chitchatTaskId}`,
        events: `/api/v1/tasks/${chitchatTaskId}/events`,
      },
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa92',
        resultType: 'ANSWER_SUMMARY',
        title: 'KnowledgeWeaver Investigation',
        summary: '你好！我是 KnowledgeWeaver 知识助手，可以帮你检索知识库中的文档和代码。',
        statusDetail: 'ANSWERED',
        unansweredItems: [],
        references: [],
        storageRef: null,
        createdAt: '2026-12-23T10:01:00Z',
        toolTraces: [],
        intentTrace: {
          primaryIntent: 'CHITCHAT',
          secondaryIntents: [],
          entities: [],
          originalQuery: '你好',
          rewrittenQuery: '你好',
          requiresContext: false,
          requiresRetrieval: false,
          complexity: 'LOW',
          executionTier: 'NON_KNOWLEDGE',
          taskMode: 'QNA',
          bypassRetrieval: true,
          useConversationMemory: false,
          suggestedTools: [],
          actualTools: [],
          fallbackTriggered: false,
          fallbackReason: null,
          elapsedMs: 110,
          inputTokens: 120,
          outputTokens: 32,
          model: 'qwen-plus',
          budget: {
            maxSteps: 0,
            maxToolCalls: 0,
            maxLlmCalls: 2,
            maxTotalTokens: 4000,
          },
        },
      },
      error: null,
      createdAt: '2026-12-23T10:00:59Z',
      updatedAt: '2026-12-23T10:01:00Z',
      finishedAt: '2026-12-23T10:01:00Z',
    });

    store.seedTask({
      id: fallbackTaskId,
      spaceId: SPACE_TEAM_ID,
      sessionId: null,
      submittedBy: '11111111-1111-4111-8111-111111111101',
      operation: 'QNA',
      knowledgeBaseIds: [KB_RESEARCH_ID],
      input: { question: 'TCP 三次握手是什么' },
      status: 'SUCCEEDED',
      executionMode: 'KNOWLEDGEWEAVER',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc93',
      links: {
        self: `/api/v1/tasks/${fallbackTaskId}`,
        events: `/api/v1/tasks/${fallbackTaskId}/events`,
      },
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa93',
        resultType: 'ANSWER_SUMMARY',
        title: 'KnowledgeWeaver Investigation',
        summary: 'TCP 三次握手包含 SYN、SYN-ACK 与 ACK。',
        statusDetail: 'ANSWERED',
        unansweredItems: [],
        references: [],
        storageRef: null,
        createdAt: '2026-12-23T10:02:00Z',
        toolTraces: [ALL_13_TOOL_TRACES[7]!],
        intentTrace: {
          primaryIntent: 'UNKNOWN',
          secondaryIntents: [],
          entities: [],
          originalQuery: 'TCP 三次握手是什么',
          rewrittenQuery: 'TCP 三次握手是什么',
          requiresContext: false,
          requiresRetrieval: true,
          complexity: 'MEDIUM',
          executionTier: 'STANDARD',
          taskMode: 'QNA',
          bypassRetrieval: false,
          useConversationMemory: false,
          suggestedTools: [],
          actualTools: ['bm25'],
          fallbackTriggered: true,
          fallbackReason: 'timeout',
          elapsedMs: 8000,
          inputTokens: 0,
          outputTokens: 0,
          model: null,
          budget: {
            maxSteps: 6,
            maxToolCalls: 6,
            maxLlmCalls: 10,
            maxTotalTokens: 48000,
          },
        },
      },
      error: null,
      createdAt: '2026-12-23T10:01:50Z',
      updatedAt: '2026-12-23T10:02:00Z',
      finishedAt: '2026-12-23T10:02:00Z',
    });

    // 1. Multi-intent DEEP investigation: collapsed by default, natural Chinese step at top, raw details nested
    const view1 = renderApp(`/spaces/${SPACE_TEAM_ID}/tasks/${intentTaskId}`, { store });
    expect(await screen.findByTestId(`task-detail-${intentTaskId}`)).toBeInTheDocument();

    const detailsEl = screen.getByTestId('investigation-tool-traces-details');
    expect(detailsEl).not.toHaveAttribute('open');

    const intentStep = screen.getByTestId('intent-trace-step');
    expect(intentStep).toHaveTextContent('理解问题');
    expect(intentStep).toHaveTextContent('识别为版本对比与调用关系分析（关注：Conv2d）');
    expect(intentStep).toHaveTextContent('深度调查策略');
    // Raw enums must NOT leak into the human-facing step
    expect(intentStep).not.toHaveTextContent('VERSION_EVOLUTION');
    expect(intentStep).not.toHaveTextContent('RELATION_ANALYSIS');

    const rawDetails = screen.getByTestId('investigation-tool-traces-raw-details');
    expect(rawDetails).not.toHaveAttribute('open');
    expect(rawDetails).toHaveTextContent('intent=VERSION_EVOLUTION + [RELATION_ANALYSIS]');
    expect(rawDetails).toHaveTextContent('tier=DEEP');
    expect(rawDetails).toHaveTextContent('budget: steps=12 · tools=12 · llm=16 · tokens=96000');
    expect(rawDetails).toHaveTextContent('tokens=310in/95out');
    view1.unmount();

    // 2. Pure CHITCHAT with 0 tool traces still shows trace summary & friendly empty-citation notice
    const view2 = renderApp(`/spaces/${SPACE_TEAM_ID}/tasks/${chitchatTaskId}`, { store });
    expect(await screen.findByTestId(`task-detail-${chitchatTaskId}`)).toBeInTheDocument();
    expect(screen.getByTestId('task-result-projection')).toHaveTextContent(
      '本次为日常交流，无需检索知识库原文。'
    );
    expect(screen.getByTestId('investigation-tool-traces-details')).toHaveTextContent(
      '查看调查过程（理解问题 · 直接回复'
    );
    expect(screen.getByTestId('intent-trace-step')).toHaveTextContent(
      '识别为日常交流，无需检索知识库原文'
    );
    view2.unmount();

    // 3. Fallback trace renders plain Chinese without exposing internal timeout code in main step
    const view3 = renderApp(`/spaces/${SPACE_TEAM_ID}/tasks/${fallbackTaskId}`, { store });
    expect(await screen.findByTestId(`task-detail-${fallbackTaskId}`)).toBeInTheDocument();
    const fbStep = screen.getByTestId('intent-trace-step');
    expect(fbStep).toHaveTextContent('采用通用检索与规划策略');
    expect(fbStep).not.toHaveTextContent('timeout');
    expect(screen.getByTestId('investigation-tool-traces-raw-details')).toHaveTextContent(
      'fallback=timeout'
    );
    view3.unmount();

    // 4. SessionDetailPage (3-column workspace) renders intent step cleanly inline
    renderApp(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });
    const sessionRow = await screen.findByTestId(`task-row-${intentTaskId}`);
    expect(sessionRow).toHaveTextContent('识别为版本对比与调用关系分析（关注：Conv2d）');
  });

  it('sanitizes raw English schema errors into friendly Chinese on TaskDetailPage and SessionDetailPage', async () => {
    const store = new MockPlatformStore();
    const failedTaskId = 'cccccccc-cccc-4ccc-8ccc-cccccccccc99';
    store.seedTask({
      id: failedTaskId,
      spaceId: SPACE_TEAM_ID,
      sessionId: SESSION_TEAM_ID,
      submittedBy: '11111111-1111-4111-8111-111111111101',
      operation: 'QNA',
      status: 'FAILED',
      executionMode: 'KNOWLEDGEWEAVER',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc99',
      links: {
        self: `/api/v1/tasks/${failedTaskId}`,
        events: `/api/v1/tasks/${failedTaskId}/events`,
      },
      knowledgeBaseIds: [KB_RESEARCH_ID],
      input: { question: '它的反向传播怎么实现？' },
      result: null,
      error: {
        code: 'SCHEMA_INVALID',
        message:
          "tool 'grep_text' argument validation failed at <root>: Additional properties are not allowed ('top_k' was unexpected)",
        retryable: true,
        occurredAt: '2026-12-24T10:00:05Z',
      },
      createdAt: '2026-12-24T10:00:00Z',
      updatedAt: '2026-12-24T10:00:05Z',
      finishedAt: '2026-12-24T10:00:05Z',
    });

    // 1. TaskDetailPage hides raw English schema error from main alert and shows friendly Chinese
    const v1 = renderApp(`/spaces/${SPACE_TEAM_ID}/tasks/${failedTaskId}`, { store });
    const failedCard = await screen.findByTestId('task-failed-summary');
    expect(failedCard).toHaveTextContent('智能检索参数校验未通过');
    const visibleAlert = within(failedCard).getByTestId('task-error-friendly-message');
    expect(visibleAlert).not.toHaveTextContent('Additional properties are not allowed');
    expect(within(failedCard).getByTestId('task-error-technical-details')).toHaveTextContent(
      'SCHEMA_INVALID'
    );
    v1.unmount();

    // 2. SessionDetailPage also renders friendly Chinese error without raw English schema message in main text
    const v2 = renderApp(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });
    const failedRow = await screen.findByTestId(`task-row-${failedTaskId}`);
    expect(within(failedRow).getByTestId('task-error-friendly-message')).toHaveTextContent(
      '智能检索参数校验未通过'
    );
    expect(within(failedRow).getByTestId('task-error-friendly-message')).not.toHaveTextContent(
      'Additional properties are not allowed'
    );
    v2.unmount();
  });

  it('truncates long filenames with title tooltip and fixed table layout in KnowledgeBaseDetailPage', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();
    const longFileName = `${'long_windows_budget_test_'.repeat(6)}spec.pdf`;
    renderApp(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, { store });
    await screen.findByTestId(`kb-detail-${KB_RESEARCH_ID}`);
    await user.click(screen.getByTestId('open-upload-file-modal-btn'));
    const uploadModal = await screen.findByTestId('upload-file-modal');
    const longFile = new File(['%PDF-1.7 long filename spec'], longFileName, {
      type: 'application/pdf',
    });
    const fileInput = within(uploadModal).getByLabelText('选择文件');
    fireEvent.change(fileInput, { target: { files: [longFile] } });
    fireEvent.submit(
      within(uploadModal).getByRole('button', { name: '开始上传' }).closest('form') as HTMLFormElement
    );
    const longLink = await screen.findByRole('link', { name: longFileName });
    expect(longLink).toHaveAttribute('title', longFileName);
    expect(longLink.closest('table')?.className).toMatch(/resourceTable/);
  });
});
