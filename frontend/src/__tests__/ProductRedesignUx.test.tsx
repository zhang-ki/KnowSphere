import { MAX_TASK_KNOWLEDGE_BASES } from '../utils/kbScope';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import type { KnowledgeBase, ResultReferenceItem, Space, Task } from '../api/types';
import { MarkdownContent } from '../components/MarkdownContent';
import { TaskLaunchForm } from '../components/TaskLaunchForm';
import { AppProvider } from '../context/AppContext';
import { answerText, buildCitationJumpUrl, parseCitationLocation } from '../utils/citations';
import { formatFriendlyTime } from '../utils/format';

const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';
const RES_FILE_ID = '66666666-6666-4666-8666-666666666601';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="ux-url">{location.search}</output>;
}

describe('Product Redesign P0/P1 UX Primitives & Flows', () => {
  it('starts a scoped chat without requiring a title', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions?kbId=${KB_RESEARCH_ID}`]}>
        <AppProvider initialMode="mock"><AppRoutes /></AppProvider>
      </MemoryRouter>
    );
    await user.click(await screen.findByRole('button', { name: '直接开始提问' }));
    expect(await screen.findByTestId('kb-scope-trigger')).toHaveTextContent('市场与行业研究库');
    expect(screen.getByLabelText('输入你的问题')).toBeEnabled();
  });

  it('retains PDF revision and reading position without falling back to stale evidence', async () => {
    const user = userEvent.setup();
    const store = new MockPlatformStore();
    const base = store.createFetch({getPersona: () => 'alice'});
    const customFetch: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const res = await base(req);
      if (new URL(req.url).pathname !== `/api/v1/resources/${RES_FILE_ID}`) return res;
      return Response.json({ ...await res.json(), agentSyncStatus: 'SYNCED' });
    };
    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_FILE_ID}?page=2&tab=content&revisionId=r1&versionId=v1&evidenceId=old`]}>
        <LocationProbe />
        <AppProvider initialMode="mock" mockStore={store} customFetch={customFetch}><AppRoutes /></AppProvider>
      </MemoryRouter>
    );
    const input = await screen.findByLabelText(/按页查看 PDF/);
    fireEvent.change(input, {target: {value: '3'}});
    await user.click(screen.getByRole('button', {name:'查看该页'}));
    const url = screen.getByTestId('ux-url');
    expect(url).toHaveTextContent('page=3');
    expect(url).toHaveTextContent('revisionId=r1');
    expect(url).toHaveTextContent('versionId=v1');
    expect(url).not.toHaveTextContent('evidenceId');
    await user.click(screen.getByRole('button', {name:/回到引用页/}));
    expect(url).toHaveTextContent('page=2');
  });

  it('hides only the technical refusal fallback', () => {
    expect(answerText('No grounded claims found for the query.')).toBe('');
    expect(answerText('缺少有效期限')).toBe('缺少有效期限');
  });

  it('renders Markdown headings, lists, GFM tables, code blocks, and blocks unsafe javascript links', () => {
    const md = [
      '# 核心结论',
      '',
      '- 条目 A：**加粗**与`行内代码`',
      '- [安全链接](https://example.com) 与 [危险脚本](javascript:alert(1))',
      '',
      '| 模块 | 状态 |',
      '| --- | --- |',
      '| 检索引擎 | 正常 |',
      '',
      '```python',
      'def verify():',
      '    return True',
      '```',
    ].join('\n');

    render(<MarkdownContent content={md} testId="md-sample" />);
    const container = screen.getByTestId('md-sample');

    expect(within(container).getByRole('heading', { name: '核心结论' })).toBeInTheDocument();
    expect(within(container).getByRole('table')).toHaveTextContent('检索引擎');
    expect(container).toHaveTextContent('def verify():');
    expect(within(container).getByRole('link', { name: '安全链接' })).toHaveAttribute(
      'href',
      'https://example.com'
    );
    expect(within(container).queryByRole('link', { name: '危险脚本' })).not.toBeInTheDocument();
  });

  it('formats human-readable PDF page and code line citations and builds direct landing URLs', () => {
    const pdfRef: ResultReferenceItem = {
      id: 'ref-pdf-1',
      referenceType: 'EVIDENCE_SUMMARY',
      knowledgeBaseId: KB_RESEARCH_ID,
      resourceId: RES_FILE_ID,
      resourceVersionId: 'ver-1',
      displayLabel: '计网笔记.pdf',
      excerptSummary: 'TCP 三次握手在第 2 页',
      locatorHint: '计网笔记.pdf#page=2',
      opaqueRef: 'kw:evidence:gen-1:ev-pdf-2',
      authorizationRequired: true,
      isHistorical: false,
      sourceRevisionId: 'rev-pdf-1',
      commitSha: null,
    };

    const md = { ...pdfRef, locatorHint: 'document.md#L4-L5', displayLabel: '交接手册' };
    expect(parseCitationLocation(md).displayHeader).toBe('交接手册 · 第 4–5 行');
    expect(buildCitationJumpUrl(SPACE_TEAM_ID, md)).toContain('path=document.md');
    const parsedPdf = parseCitationLocation(pdfRef);
    expect(parsedPdf.displayHeader).toBe('计网笔记.pdf · 第 2 页');
    expect(parsedPdf.page).toBe(2);
    expect(parsedPdf.evidenceId).toBe('ev-pdf-2');

    const pdfUrl = buildCitationJumpUrl(SPACE_TEAM_ID, pdfRef);
    expect(pdfUrl).toContain('tab=content');
    expect(pdfUrl).toContain('page=2');
    expect(pdfUrl).toContain('evidenceId=ev-pdf-2');
    expect(pdfUrl).toContain('versionId=ver-1');

    const codeRef: ResultReferenceItem = {
      ...pdfRef,
      id: 'ref-code-1',
      displayLabel: 'pricing.py',
      locatorHint: 'src/billing/pricing.py#L38-L54 @49d263f',
      isHistorical: true,
      commitSha: '49d263f88112233',
    };
    const parsedCode = parseCitationLocation(codeRef);
    expect(parsedCode.displayHeader).toBe('pricing.py · 历史版本 @49d263f · 第 38–54 行');
    expect(parsedCode.lineStart).toBe(38);
    expect(parsedCode.lineEnd).toBe(54);
  });

  it('formats friendly relative Chinese timestamps', () => {
    const justNow = new Date(Date.now() - 15_000).toISOString();
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(formatFriendlyTime(justNow)).toBe('刚刚');
    expect(formatFriendlyTime(fiveMinAgo)).toBe('5 分钟前');
    expect(formatFriendlyTime(null)).toBe('—');
  });

  it('displays clear INSUFFICIENT guidance with modify-question and adjust-scope entries on TaskDetailPage', async () => {
    const store = new MockPlatformStore();
    const insufficientTaskId = '99999999-9999-4999-8999-999999999977';
    const task: Task = {
      id: insufficientTaskId,
      spaceId: SPACE_TEAM_ID,
      sessionId: '88888888-8888-4888-8888-888888888801',
      submittedBy: '11111111-1111-4111-8111-111111111101',
      operation: 'QNA',
      knowledgeBaseIds: [KB_RESEARCH_ID],
      input: { question: '火星基地的能源预算表是多少？' },
      status: 'SUCCEEDED',
      executionMode: 'KNOWLEDGEWEAVER',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc77',
      links: {
        self: `/api/v1/tasks/${insufficientTaskId}`,
        events: `/api/v1/tasks/${insufficientTaskId}/events`,
      },
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa77',
        resultType: 'ANSWER_SUMMARY',
        title: null,
        summary: '当前所选知识库未检索到与火星基地能源预算相关的文档。',
        statusDetail: 'INSUFFICIENT',
        unansweredItems: ['火星基地能源预算明细'],
        references: [],
        storageRef: null,
        createdAt: '2026-12-09T10:00:00Z',
        toolTraces: [],
      },
      error: null,
      createdAt: '2026-12-09T10:00:00Z',
      updatedAt: '2026-12-09T10:00:00Z',
      finishedAt: '2026-12-09T10:00:00Z',
    };
    store.seedTask(task);

    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/tasks/${insufficientTaskId}`]}>
        <AppProvider initialMode="mock" mockStore={store}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const banner = await screen.findByTestId('insufficient-banner');
    expect(await screen.findByText('市场与行业研究库')).toBeInTheDocument();
    expect(banner).toHaveTextContent('所选知识库里找不到足够依据');
    expect(within(banner).getByRole('link', { name: '修改问题' })).toBeInTheDocument();
    const adjust = within(banner).getByRole('link', { name: '调整知识库范围' });
    for (const link of [adjust, within(banner).getByRole('link', { name: '修改问题' })]) {
      const url = new URL(link.getAttribute('href')!, window.location.href);
      expect(url.searchParams.getAll('kbId')).toEqual(task.knowledgeBaseIds);
      expect(url.searchParams.get('prefill')).toBe(task.input.question);
    }
    await userEvent.setup().click(adjust);
    expect(await screen.findByTestId('kb-scope-trigger')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('输入你的问题')).toHaveValue(task.input.question);
  });

  it('hides failed and INSUFFICIENT retry links on TaskDetailPage for read-only VIEWER', async () => {
    const SPACE_READONLY_ID = '33333333-3333-4333-8333-333333333303';
    const SESSION_READONLY_ID = '88888888-8888-4888-8888-888888888803';
    const KB_READONLY_ID = '55555555-5555-4555-8555-555555555504';
    const store = new MockPlatformStore();

    const failedTask: Task = {
      id: '99999999-9999-4999-8999-999999999978',
      spaceId: SPACE_READONLY_ID,
      sessionId: SESSION_READONLY_ID,
      submittedBy: '11111111-1111-4111-8111-111111111101',
      operation: 'QNA',
      knowledgeBaseIds: [KB_READONLY_ID],
      input: { question: '失败任务只读测试' },
      status: 'FAILED',
      executionMode: 'KNOWLEDGEWEAVER',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc78',
      links: {
        self: '/api/v1/tasks/99999999-9999-4999-8999-999999999978',
        events: '/api/v1/tasks/99999999-9999-4999-8999-999999999978/events',
      },
      result: null,
      error: {
        code: 'AGENT_EXECUTION_FAILED',
        message: '后台检索异常',
        retryable: true,
        occurredAt: '2026-12-22T10:00:01Z',
      },
      createdAt: '2026-12-22T10:00:00Z',
      updatedAt: '2026-12-22T10:00:01Z',
      finishedAt: '2026-12-22T10:00:01Z',
    };
    const insufficientTask: Task = {
      ...failedTask,
      id: '99999999-9999-4999-8999-999999999979',
      input: { question: '拒答任务只读测试' },
      status: 'SUCCEEDED',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc79',
      links: {
        self: '/api/v1/tasks/99999999-9999-4999-8999-999999999979',
        events: '/api/v1/tasks/99999999-9999-4999-8999-999999999979/events',
      },
      error: null,
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa79',
        resultType: 'ANSWER_SUMMARY',
        title: null,
        summary: 'No grounded claims found for the query.',
        statusDetail: 'INSUFFICIENT',
        unansweredItems: [],
        references: [],
        storageRef: null,
        createdAt: '2026-12-22T10:00:01Z',
        toolTraces: [],
      },
    };
    store.seedTask(failedTask);
    store.seedTask(insufficientTask);

    const view1 = render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_READONLY_ID}/tasks/${failedTask.id}`]}>
        <AppProvider initialMode="mock" initialPersona="carol" mockStore={store}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );
    const failedCard = await screen.findByTestId('task-failed-summary');
    expect(within(failedCard).queryByRole('link', { name: '修改问题重试' })).not.toBeInTheDocument();
    expect(within(failedCard).queryByRole('link', { name: '调整知识库范围' })).not.toBeInTheDocument();
    view1.unmount();

    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_READONLY_ID}/tasks/${insufficientTask.id}`]}>
        <AppProvider initialMode="mock" initialPersona="carol" mockStore={store}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );
    const insufficientBanner = await screen.findByTestId('insufficient-banner');
    expect(within(insufficientBanner).queryByRole('link', { name: '修改问题' })).not.toBeInTheDocument();
    expect(within(insufficientBanner).queryByRole('link', { name: '调整知识库范围' })).not.toBeInTheDocument();
  });

  it('displays SYNC_FAILED reason and recovery button on ResourceDetailPage and format-mismatch hint in Upload New Version modal', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const failingFetch: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === `/api/v1/resources/${RES_FILE_ID}` && req.method === 'GET') {
        const orig = await baseFetch(req);
        const data = (await orig.json()) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            ...data,
            agentSyncStatus: 'SYNC_FAILED',
            lastSyncError: 'PDF 文件已加密，无法解析正文内容',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    render(
      <MemoryRouter
        initialEntries={[`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_FILE_ID}`]}
      >
        <AppProvider initialMode="mock" mockStore={store} customFetch={failingFetch}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const failedBanner = await screen.findByTestId('resource-sync-failed-banner');
    expect(failedBanner).toHaveTextContent('索引失败');
    expect(failedBanner).toHaveTextContent('PDF 文件已加密，无法解析正文内容');

    // Clicking recovery button opens Upload New Version modal and warns on incompatible format (.md on .pdf resource)
    await user.click(within(failedBanner).getByRole('button', { name: '重新上传新版本' }));
    const modal = await screen.findByTestId('upload-version-modal');
    const mdFile = new File(['# mismatch'], 'notes.md', { type: 'text/markdown' });
    fireEvent.change(within(modal).getByLabelText('选择新版本文件'), {
      target: { files: [mdFile] },
    });

    expect(await within(modal).findByTestId('format-mismatch-warning')).toHaveTextContent(
      '格式不兼容提示'
    );
    expect(within(modal).getByRole('button', { name: '确认上传' })).toBeDisabled();
  });

  it('shows searchable/indexing readiness counts per KB and explains why selected KBs have no searchable resources', async () => {
    const user = userEvent.setup();
    const space: Space = {
      id: SPACE_TEAM_ID,
      name: '研发空间',
      type: 'TEAM',
      ownerUserId: '11111111-1111-4111-8111-111111111101',
      organizationId: '22222222-2222-4222-8222-222222222201',
      status: 'ACTIVE',
      role: 'OWNER',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };
    const makeKb = (overrides: Partial<KnowledgeBase> & { id: string; name: string }): KnowledgeBase => ({
      spaceId: SPACE_TEAM_ID,
      description: null,
      status: 'ACTIVE',
      resourceCount: 0,
      searchableResourceCount: 0,
      indexingResourceCount: 0,
      failedResourceCount: 0,
      bookmarkResourceCount: 0,
      archivedResourceCount: 0,
      createdBy: '11111111-1111-4111-8111-111111111101',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      ...overrides,
    });
    const kbs: KnowledgeBase[] = [
      makeKb({
        id: '55555555-5555-4555-8555-5555555555a1',
        name: '核心文档库',
        resourceCount: 5,
        searchableResourceCount: 3,
        indexingResourceCount: 1,
        bookmarkResourceCount: 1,
      }),
      makeKb({
        id: '55555555-5555-4555-8555-5555555555a2',
        name: '纯书签库',
        resourceCount: 2,
        bookmarkResourceCount: 2,
      }),
      makeKb({
        id: '55555555-5555-4555-8555-5555555555a3',
        name: '全归档资料库',
        resourceCount: 2,
        archivedResourceCount: 2,
      }),
    ];

    render(
      <MemoryRouter>
        <AppProvider initialMode="mock">
          <TaskLaunchForm space={space} knowledgeBases={kbs} onTaskCreated={() => {}} />
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('kb-scope-chip-55555555-5555-4555-8555-5555555555a1')).toHaveTextContent(
      '3 份可提问 · 1 份索引中'
    );
    expect(screen.getByTestId('kb-scope-chip-55555555-5555-4555-8555-5555555555a2')).toHaveTextContent(
      '仅 2 个链接'
    );
    expect(screen.getByTestId('kb-scope-chip-55555555-5555-4555-8555-5555555555a3')).toHaveTextContent(
      '资料均已归档'
    );
    expect(screen.getByTestId('kb-scope-indexing-hint')).toHaveTextContent(
      '当前范围共 3 份资料可提问，另有 1 份正在建立索引'
    );

    // Select only the bookmark-only KB -> explains why nothing is searchable
    await user.click(screen.getByRole('button', { name: '清空' }));
    await user.click(screen.getByTestId('kb-scope-chip-55555555-5555-4555-8555-5555555555a2'));
    expect(screen.getByTestId('kb-scope-readiness-notice')).toHaveTextContent(
      '仅包含 2 个网页链接（仅保存链接不参与问答）'
    );

    // Switch to all-archived-resources KB -> explains archived exclusion
    await user.click(screen.getByRole('button', { name: '清空' }));
    await user.click(screen.getByTestId('kb-scope-chip-55555555-5555-4555-8555-5555555555a3'));
    expect(screen.getByTestId('kb-scope-readiness-notice')).toHaveTextContent('均已归档（不参与新提问）');
  });

  it('preselects the source KB when entering Q&A from KnowledgeBaseDetailPage and remembers scope within a session', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();
    const sessionId = '88888888-8888-4888-8888-888888888801';
    const kb2Id = '55555555-5555-4555-8555-555555555502';

    const view1 = render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`]}>
        <LocationProbe />
        <AppProvider initialMode="mock" mockStore={store}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    // Click 去提问 from KB detail -> arrives on SessionsPage with ?kbId=...
    const askLink = await screen.findByRole('link', { name: '去提问' });
    await user.click(askLink);
    expect(await screen.findByTestId('sessions-preselected-kb-banner')).toBeInTheDocument();

    // Enter an existing session -> scope trigger shows preselected KB, open scope panel to inspect checkboxes
    const sessionCard = await screen.findByTestId(`session-card-${sessionId}`);
    await user.click(within(sessionCard).getByRole('link', { name: '进入会话' }));
    expect(await screen.findByTestId(`session-detail-${sessionId}`)).toBeInTheDocument();

    expect(screen.getByTestId('kb-scope-trigger')).toHaveTextContent('市场与行业研究库');
    await user.click(screen.getByTestId('kb-scope-trigger'));

    const kb1Checkbox = within(
      screen.getByTestId(`kb-scope-chip-${KB_RESEARCH_ID}`)
    ).getByRole('checkbox');
    const kb2Checkbox = within(screen.getByTestId(`kb-scope-chip-${kb2Id}`)).getByRole('checkbox');
    expect(kb1Checkbox).toBeChecked();
    expect(kb2Checkbox).not.toBeChecked();

    // User customizes scope to ONLY kb2Id in this session
    await user.type(screen.getByLabelText('输入你的问题'), '保留草稿');
    await user.click(kb1Checkbox);
    expect(screen.getByTestId('ux-url')).not.toHaveTextContent('kbId');
    expect(screen.getByLabelText('输入你的问题')).toHaveValue('保留草稿');
    await user.click(kb2Checkbox);
    expect(kb1Checkbox).not.toBeChecked();
    expect(kb2Checkbox).toBeChecked();
    view1.unmount();

    // Re-opening the same session without ?kbId= restores the remembered scope [kb2Id]
    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${sessionId}`]}>
        <AppProvider initialMode="mock" mockStore={store}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );
    expect(await screen.findByTestId(`session-detail-${sessionId}`)).toBeInTheDocument();
    await user.click(screen.getByTestId('kb-scope-trigger'));
    expect(
      within(screen.getByTestId(`kb-scope-chip-${KB_RESEARCH_ID}`)).getByRole('checkbox')
    ).not.toBeChecked();
    expect(
      within(screen.getByTestId(`kb-scope-chip-${kb2Id}`)).getByRole('checkbox')
    ).toBeChecked();
  });

  it('caps default KB selection at 20 and warns before submitting when trying to select a 21st KB', async () => {
    const user = userEvent.setup();
    const space: Space = {
      id: SPACE_TEAM_ID,
      name: '大型研发空间',
      type: 'TEAM',
      ownerUserId: '11111111-1111-4111-8111-111111111101',
      organizationId: '22222222-2222-4222-8222-222222222201',
      status: 'ACTIVE',
      role: 'OWNER',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };
    const manyKbs: KnowledgeBase[] = Array.from({ length: 22 }, (_, i) => ({
      id: `55555555-5555-4555-8555-5555555500${String(i + 1).padStart(2, '0')}`,
      spaceId: SPACE_TEAM_ID,
      name: `知识库-${i + 1}`,
      description: null,
      status: 'ACTIVE',
      resourceCount: 1,
      searchableResourceCount: i < 20 ? 1 : 0,
      indexingResourceCount: 0,
      failedResourceCount: 0,
      bookmarkResourceCount: i < 20 ? 0 : 1,
      archivedResourceCount: 0,
      createdBy: '11111111-1111-4111-8111-111111111101',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    }));

    render(
      <MemoryRouter>
        <AppProvider initialMode="mock">
          <TaskLaunchForm space={space} knowledgeBases={manyKbs} onTaskCreated={() => {}} />
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('kb-scope-selector')).toHaveTextContent(
      `已选 ${MAX_TASK_KNOWLEDGE_BASES} / 22，单次最多 ${MAX_TASK_KNOWLEDGE_BASES} 个`
    );
    expect(screen.getByTestId('kb-scope-limit-notice')).toHaveTextContent('最多选择 20 个知识库');

    // Attempt to check the 21st KB -> blocked with pre-submit warning
    const kb21Checkbox = within(
      screen.getByTestId('kb-scope-chip-55555555-5555-4555-8555-555555550021')
    ).getByRole('checkbox');
    expect(kb21Checkbox).not.toBeChecked();
    await user.click(kb21Checkbox);
    expect(kb21Checkbox).not.toBeChecked();
    expect(screen.getByTestId('task-form-validation')).toHaveTextContent('单次提问最多选择 20 个知识库');
  });
});
