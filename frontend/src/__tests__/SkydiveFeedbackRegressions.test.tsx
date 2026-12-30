import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import type { ResourceContextReadRequest, ResultReferenceItem } from '../api/types';
import { CitationSourceList } from '../components/InvestigationTracePanel';
import { AppProvider } from '../context/AppContext';
import { buildStudioArtifactsKey, type StudioArtifact } from '../utils/notebookNotes';

const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const SESSION_TEAM_ID = '88888888-8888-4888-8888-888888888801';
const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';
const KB_PRODUCT_ID = '55555555-5555-4555-8555-555555555502';
const RES_PDF_ID = '66666666-6666-4666-8666-666666666601';

function renderWithStore(
  initialRoute: string,
  options?: {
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
          initialPersona="alice"
          mockStore={store}
          customFetch={options?.customFetch}
        >
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    ),
  };
}

describe('Skydive Browser Walkthrough Feedback Regressions', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('PDF direct page-1 lookup avoids staging-name 404 and validates upper-bound pages', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const recordedContextReqs: ResourceContextReadRequest[] = [];

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}` && req.method === 'GET') {
        const res = await baseFetch(req);
        const body = await res.json();
        body.displayName = '计网笔记.pdf';
        body.agentSyncStatus = 'SYNCED';
        body.latestVersion = {
          ...body.latestVersion,
          fileName: '计网笔记.pdf',
          mediaType: 'application/pdf',
        };
        return Response.json(body);
      }
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}/outline`) {
        return Response.json({
          resourceId: RES_PDF_ID,
          kwSourceId: 'kw-src-pdf-1',
          revisionId: null,
          documents: [
            {
              documentId: 'doc-pdf-1',
              relativePath: 'document.pdf',
              language: 'zh',
              pageCount: 65,
              lineCount: null,
              entries: [
                {
                  structureId: 's-1',
                  title: '第一章 计算机网络概述',
                  kind: 'section',
                  level: 1,
                  page: 1,
                  lineStart: null,
                  lineEnd: null,
                  evidenceId: 'ev-p1',
                },
              ],
            },
          ],
        });
      }
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}/context/read` && req.method === 'POST') {
        const payload = (await req.json()) as ResourceContextReadRequest;
        recordedContextReqs.push(payload);
        if (payload.path === '计网笔记.pdf') {
          return Response.json(
            { code: 'NOT_FOUND', message: 'MISSING_REFERENCE', requestId: 'req-404', details: [] },
            { status: 404 }
          );
        }
        return Response.json({
          resourceId: RES_PDF_ID,
          kwSourceId: 'kw-src-pdf-1',
          relativePath: 'document.pdf',
          revisionId: null,
          truncated: false,
          passages:
            payload.pageStart && payload.pageStart <= 65
              ? [
                  {
                    evidenceId: `ev-p${payload.pageStart}`,
                    text: `第 ${payload.pageStart} 页正文内容`,
                    locator: { path: 'document.pdf', page: payload.pageStart },
                  },
                ]
              : [],
        });
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderWithStore(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_PDF_ID}`,
      { store, customFetch }
    );

    expect(await screen.findByText(/（共 65 页）/)).toBeInTheDocument();

    // Direct page 1 click WITHOUT clicking any outline entry first
    await user.click(screen.getByRole('button', { name: '查看该页' }));
    expect(await screen.findByText('第 1 页正文内容')).toBeInTheDocument();
    expect(recordedContextReqs.length).toBeGreaterThan(0);
    expect(recordedContextReqs.every((r) => r.path !== '计网笔记.pdf')).toBe(true);

    // Upper-bound validation: page 66 rejected inline while keeping page 1 visible
    const pageInput = screen.getByLabelText(/按页查看 PDF/);
    await user.clear(pageInput);
    await user.type(pageInput, '66');
    await user.click(screen.getByRole('button', { name: '查看该页' }));

    expect(await screen.findByTestId('pdf-page-validation-error')).toHaveTextContent(
      '页码超出范围：该文档共 65 页，请输入 1–65 之间的页码。'
    );
    expect(screen.getByText('第 1 页正文内容')).toBeInTheDocument();
  });

  it('shows explicit out-of-range recovery card when opening PDF directly with ?page=66 URL', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}` && req.method === 'GET') {
        const res = await baseFetch(req);
        const body = await res.json();
        body.displayName = '计网笔记.pdf';
        body.agentSyncStatus = 'SYNCED';
        body.latestVersion = {
          ...body.latestVersion,
          fileName: '计网笔记.pdf',
          mediaType: 'application/pdf',
        };
        return Response.json(body);
      }
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}/outline`) {
        return Response.json({
          resourceId: RES_PDF_ID,
          kwSourceId: 'kw-src-pdf-1',
          revisionId: null,
          documents: [
            {
              documentId: 'doc-pdf-1',
              relativePath: 'document.pdf',
              language: 'zh',
              pageCount: 65,
              lineCount: null,
              entries: [],
            },
          ],
        });
      }
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}/context/read` && req.method === 'POST') {
        return Response.json({
          resourceId: RES_PDF_ID,
          kwSourceId: 'kw-src-pdf-1',
          relativePath: 'document.pdf',
          revisionId: null,
          truncated: false,
          passages: [],
        });
      }
      return baseFetch(req);
    };

    renderWithStore(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_PDF_ID}?tab=content&page=66`,
      { store, customFetch }
    );

    expect(await screen.findByTestId('pdf-page-out-of-range-alert')).toHaveTextContent(
      '页码超出范围：第 66 页不存在'
    );
    expect(screen.getByTestId('citation-target-banner')).toHaveTextContent('页码超出范围：');
    expect(screen.getByRole('button', { name: '回到第 1 页' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '查看最后一页（第 65 页）' })).toBeInTheDocument();
  });

  it('Studio card expands beyond 4 citations to expose all 12 references and localizes insufficient text', async () => {
    const store = new MockPlatformStore();
    const twelveRefs: ResultReferenceItem[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `ref-fn-${idx + 1}`,
      referenceType: 'RESOURCE_LINK',
      displayLabel: 'functions.py',
      knowledgeBaseId: KB_RESEARCH_ID,
      resourceId: RES_PDF_ID,
      locatorHint: `functions.py#L${650 + idx * 5}-L${654 + idx * 5}`,
      excerptSummary: idx === 6 ? 'def forward(self, x): Softmax forward' : `snippet ${idx + 1}`,
      opaqueRef: `kw:evidence:gen-1:ev-${idx + 1}`,
      authorizationRequired: true,
      isHistorical: false,
      sourceRevisionId: 'rev-1',
      commitSha: null,
      resourceVersionId: 'ver-1',
    }));

    const artifacts: StudioArtifact[] = [
      {
        id: 'art-guide-12',
        kind: 'study-guide',
        title: '学习指南',
        taskId: 'task-guide-12',
        operation: 'QNA',
        knowledgeBaseIds: [KB_RESEARCH_ID],
        status: 'SUCCEEDED',
        statusDetail: 'ANSWERED',
        summary: '## Softmax 与激活函数\n\n详细覆盖 Softmax 构造、forward 与 backward。',
        unansweredItems: [],
        references: twelveRefs,
        errorMessage: null,
        createdAt: '2026-12-29T10:00:00Z',
        updatedAt: '2026-12-29T10:00:05Z',
      },
      {
        id: 'art-insuff',
        kind: 'briefing',
        title: '专题简报',
        taskId: 'task-insuff',
        operation: 'QNA',
        knowledgeBaseIds: [KB_RESEARCH_ID],
        status: 'SUCCEEDED',
        statusDetail: 'INSUFFICIENT',
        summary: 'No grounded claims found for the query.',
        unansweredItems: [],
        references: [],
        errorMessage: null,
        createdAt: '2026-12-29T09:59:00Z',
        updatedAt: '2026-12-29T09:59:05Z',
      },
    ];
    const storageKey = buildStudioArtifactsKey('alice', SPACE_TEAM_ID, SESSION_TEAM_ID);
    window.localStorage.setItem(storageKey, JSON.stringify(artifacts));

    const user = userEvent.setup();
    renderWithStore(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });

    expect(await screen.findByTestId('studio-artifact-refs-count-art-guide-12')).toHaveTextContent(
      '参考来源（12）'
    );
    expect(screen.queryByTestId('result-reference-ref-fn-7')).not.toBeInTheDocument();

    // Expand all 12 citations (exposes #7 Softmax.forward)
    await user.click(screen.getByTestId('studio-artifact-toggle-refs-art-guide-12'));
    expect(await screen.findByTestId('result-reference-ref-fn-7')).toHaveTextContent(
      'Softmax forward'
    );
    expect(screen.getByTestId('studio-artifact-toggle-refs-art-guide-12')).toHaveTextContent(
      '收起部分依据'
    );

    // Raw English insufficient text is localized cleanly
    expect(screen.queryByText('No grounded claims found for the query.')).not.toBeInTheDocument();
    expect(screen.getByTestId('studio-artifact-insufficient-art-insuff')).toHaveTextContent(
      '所选知识库里找不到足够依据'
    );
  });

  it('deleted resource hides 可以提问, updates citation banner, and blocks explore without calling backend 422', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let outlineCalls = 0;

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}` && req.method === 'GET') {
        const res = await baseFetch(req);
        const body = await res.json();
        body.displayName = 'east.md';
        body.status = 'DELETED';
        body.agentSyncStatus = 'SYNCED'; // Historical DB status prior to delete
        body.deletedAt = '2026-12-28T08:00:00Z';
        return Response.json(body);
      }
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}/outline`) {
        outlineCalls += 1;
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderWithStore(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_PDF_ID}?tab=content&lineStart=3&evidenceId=ev-east`,
      { store, customFetch }
    );

    expect(await screen.findByTestId(`resource-detail-${RES_PDF_ID}`)).toBeInTheDocument();
    expect(screen.queryByText('可以提问')).not.toBeInTheDocument();
    expect(screen.getByText('已删除')).toBeInTheDocument();
    expect(screen.getByTestId('citation-target-banner')).toHaveTextContent(
      '历史引用对应资料已删除（原文不可用）'
    );
    expect(screen.getByTestId('resource-deleted-content-card')).toHaveTextContent(
      '此资料已删除，正文不可用'
    );
    expect(screen.queryByText(/请按上方提示重新上传/)).not.toBeInTheDocument();

    await user.click(screen.getByTestId('resource-tab-explore'));
    expect(await screen.findByTestId('resource-explore-deleted')).toHaveTextContent(
      '此资料已删除，探索与检索不可用'
    );
    expect(outlineCalls).toBe(0);
  });

  it('unready SYNC_PENDING resource shows explicit notice on Explore tab instead of hitting 404', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === `/api/v1/resources/${RES_PDF_ID}` && req.method === 'GET') {
        const res = await baseFetch(req);
        const body = await res.json();
        body.displayName = 'Skydive-version-test-v1.md';
        body.agentSyncStatus = 'SYNC_PENDING';
        body.syncStage = 'QUEUED';
        body.sourceMetadata = {};
        return Response.json(body);
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderWithStore(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_PDF_ID}?tab=explore`,
      { store, customFetch }
    );

    expect(await screen.findByTestId('resource-explore-unready')).toHaveTextContent(
      '正在排队等待处理，暂不可探索'
    );
    await user.click(screen.getByTestId('resource-tab-content'));
    expect(await screen.findByText('正在排队等待处理')).toBeInTheDocument();
  });

  it('renders distinct knowledge base badges on cross-KB same-name PDF citation cards', () => {
    const refs: ResultReferenceItem[] = [
      {
        id: 'ref-kb-a',
        referenceType: 'RESOURCE_LINK',
        displayLabel: '计网笔记.pdf',
        knowledgeBaseId: KB_RESEARCH_ID,
        resourceId: 'res-a',
        locatorHint: 'document.pdf#page=1',
        excerptSummary: 'test 库中的计网笔记第 1 页',
        opaqueRef: null,
        authorizationRequired: true,
        isHistorical: false,
        sourceRevisionId: 'rev-a',
        commitSha: null,
        resourceVersionId: 'ver-a',
      },
      {
        id: 'ref-kb-b',
        referenceType: 'RESOURCE_LINK',
        displayLabel: '计网笔记.pdf',
        knowledgeBaseId: KB_PRODUCT_ID,
        resourceId: 'res-b',
        locatorHint: 'document.pdf#page=1',
        excerptSummary: 'ft-local 库中的计网笔记第 1 页',
        opaqueRef: null,
        authorizationRequired: true,
        isHistorical: false,
        sourceRevisionId: 'rev-b',
        commitSha: null,
        resourceVersionId: 'ver-b',
      },
    ];
    const kbNames = new Map<string, string>([
      [KB_RESEARCH_ID, 'test'],
      [KB_PRODUCT_ID, 'ft-local-75adb752 upload'],
    ]);

    render(
      <CitationSourceList
        references={refs}
        checkingRefId={null}
        knowledgeBaseNames={kbNames}
        onOpenReference={() => {}}
      />
    );

    expect(screen.getByTestId('citation-kb-badge-ref-kb-a')).toHaveTextContent('test');
    expect(screen.getByTestId('citation-kb-badge-ref-kb-b')).toHaveTextContent(
      'ft-local-75adb752 upload'
    );
  });

  it('distinguishes filter-empty from truly-empty on Resource list and Task list with clear-filter reset', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();

    // 1. Resource list filter-empty
    const kbView = renderWithStore(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`,
      { store }
    );
    const searchInput = await screen.findByLabelText('搜索资料');
    fireEvent.change(searchInput, { target: { value: 'ZZZ-NON-EXISTENT-999' } });

    expect(await screen.findByText('没有符合当前筛选条件的资料')).toBeInTheDocument();
    expect(screen.queryByText('还没有资料')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('clear-resource-filters-btn'));
    await waitFor(() => {
      expect(screen.queryByText('没有符合当前筛选条件的资料')).not.toBeInTheDocument();
    });
    kbView.unmount();

    // 2. Task list filter-empty
    renderWithStore(`/spaces/${SPACE_TEAM_ID}/tasks`, { store });
    const statusSelect = await screen.findByLabelText('状态');
    fireEvent.change(statusSelect, { target: { value: 'QUEUED' } });

    expect(await screen.findByText('没有符合当前筛选条件的提问记录')).toBeInTheDocument();
    expect(screen.queryByText('还没有提问记录')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('clear-task-filters-btn'));
    await waitFor(() => {
      expect(screen.queryByText('没有符合当前筛选条件的提问记录')).not.toBeInTheDocument();
    });
  });
});
