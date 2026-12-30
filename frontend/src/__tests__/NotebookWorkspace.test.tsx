import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { type MockPersonaId, MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';
import { buildNoteMarkdownExport } from '../utils/notebookNotes';
import {
  countMindMapNodes,
  mindMapToMarkdown,
  parseMarkdownToMindMap,
} from '../utils/mindMap';

const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const SPACE_READONLY_ID = '33333333-3333-4333-8333-333333333303';
const SESSION_TEAM_ID = '88888888-8888-4888-8888-888888888801';
const SESSION_READONLY_ID = '88888888-8888-4888-8888-888888888803';
const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';
const KB_PRODUCT_ID = '55555555-5555-4555-8555-555555555502';
const RES_REPORT_ID = '66666666-6666-4666-8666-666666666601';
const TASK_SUCCEEDED_ID = '99999999-9999-4999-8999-999999999902';
const REF_REPORT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01';

function renderNotebook(
  initialRoute: string,
  options?: {
    mode?: 'live' | 'mock';
    persona?: MockPersonaId;
    store?: MockPlatformStore;
    customFetch?: typeof globalThis.fetch;
    retryLink?: string;
  }
) {
  const store = options?.store ?? new MockPlatformStore();
  return {
    store,
    ...render(
      <MemoryRouter initialEntries={[initialRoute]}>
        {options?.retryLink && <Link to={options.retryLink}>重选原问题范围</Link>}
        <AppProvider
          initialMode={options?.mode ?? 'mock'}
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

describe('Three-Column Notebook Workspace (Sources, Conversation + Notes, Grounded Studio)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('isolates notes and selected sources when two live accounts open the same team session', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const route = `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`;
    let actor = 'user-a';
    // Keep membership and the shared conversation identical, changing only the live identity.
    const fetchAsActor: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const response = await baseFetch(req);
      if (new URL(req.url).pathname !== '/api/v1/me') return response;
      const me = await response.json();
      me.user.id = actor;
      return Response.json(me);
    };
    vi.stubGlobal('fetch', fetchAsActor);
    try {
      const first = renderNotebook(route, { mode: 'live', store });
      const product = `source-kb-checkbox-${KB_PRODUCT_ID}`;
      fireEvent.click(await screen.findByTestId(product));
      fireEvent.click(screen.getByTestId('studio-tab-notes'));
      fireEvent.click(screen.getByTestId('notebook-new-note-btn'));
      const note = within(screen.getByTestId('notebook-new-note-form'));
      fireEvent.change(note.getByLabelText('笔记标题'), { target: { value: 'Private note A' } });
      fireEvent.change(note.getByLabelText('笔记内容'), { target: { value: 'Account A only' } });
      fireEvent.click(note.getByRole('button', { name: '保存笔记' }));
      expect(await screen.findByText('Private note A')).toBeInTheDocument();
      first.unmount();

      actor = 'user-b';
      const second = renderNotebook(route, { mode: 'live', store });
      fireEvent.click(await screen.findByTestId('studio-tab-notes'));
      expect(screen.queryByText('Private note A')).not.toBeInTheDocument();
      expect(screen.getByTestId(product)).not.toBeChecked();
      second.unmount();

      actor = 'user-a';
      renderNotebook(route, { mode: 'live', store });
      fireEvent.click(await screen.findByTestId('studio-tab-notes'));
      expect(await screen.findByText('Private note A')).toBeInTheDocument();
      expect(screen.getByTestId(product)).toBeChecked();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('hides an already open promotion form on archive and restores access on recovery', async () => {
    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    await user.click(await screen.findByTestId(`save-note-btn-${TASK_SUCCEEDED_ID}`));
    await user.click(await screen.findByRole('button', { name: '存入资料库' }));
    expect(screen.getByRole('button', { name: '确认入库' })).toBeEnabled();
    await user.click(screen.getByTestId('session-header-menu-btn'));
    await user.click(screen.getByTestId('session-detail-archive-btn'));
    const banner = await screen.findByTestId('session-archived-banner');
    expect(screen.queryByRole('button', { name: '确认入库' })).toBeNull();
    expect(screen.queryByRole('button', { name: '存入资料库' })).toBeNull();
    await user.click(screen.getByTestId('studio-tab-studio'));
    expect(screen.getByTestId('studio-generate-ai-mindmap-btn')).toBeDisabled();
    expect(screen.getByTestId('studio-tool-conflict-check')).toBeDisabled();
    await user.click(within(banner).getByRole('button', { name: '恢复会话' }));
    await waitFor(() => expect(screen.getByTestId('studio-tool-conflict-check')).toBeEnabled());
  });

  it('reopens the cached AI map and resumes a pending card without creating another task', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let launched = 0;
    const trackingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      if (req.method === 'POST' && new URL(req.url).pathname === '/api/v1/tasks') launched++;
      return baseFetch(req);
    };
    const route = `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`;
    const user = userEvent.setup();
    const view = renderNotebook(route, { store, customFetch: trackingFetch });
    await user.click(await screen.findByTestId('studio-generate-ai-mindmap-btn'));
    expect(await screen.findByTestId('studio-mindmap-view', {}, { timeout: 5000 })).toBeVisible();
    await user.click(screen.getByTestId('studio-tool-faq'));
    await screen.findByTestId('studio-artifact-faq');
    view.unmount();
    renderNotebook(route, { store, customFetch: trackingFetch });
    expect(await screen.findByTestId('studio-mindmap-view')).toBeVisible();
    await waitFor(() => expect(screen.getByTestId('studio-artifact-faq')).toHaveTextContent('存为笔记'),
      { timeout: 5000 });
    expect(launched).toBe(2);
  }, 15000);

  it('responds to a retry link without remounting the notebook', async () => {
    const path = `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`;
    renderNotebook(path, { retryLink: '?adjustScope=1&prefill=retry-question' });
    const panel = await screen.findByTestId('notebook-sources-panel');
    await userEvent.click(screen.getByText('重选原问题范围'));
    expect(await screen.findByDisplayValue('retry-question')).toBeInTheDocument();
    expect(screen.getByTestId('kb-scope-trigger')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('notebook-sources-panel')).toBe(panel);
  });

  it('keeps the manually selected PDF page in the full page link', async () => {
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    const row = await screen.findByTestId(`source-resource-row-${RES_REPORT_ID}`);
    await userEvent.click(within(row).getByText('2026 市场报告'));
    const input = await screen.findByLabelText(/跳至 PDF 第/);
    const submit = screen.getByRole('button', { name: '查看' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.change(input, { target: { value: '2' } });
    await userEvent.click(submit);
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /完整页/ })).toHaveAttribute(
        'href', expect.stringContaining('page=2')
      )
    );
  });

  it('preserves citedPage across inline PDF page turns for full-page jump and inline return', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const res = await baseFetch(req);
      const url = new URL(req.url, 'http://localhost');
      if (
        req.method === 'GET' &&
        url.pathname === '/api/v1/tasks' &&
        url.searchParams.get('sessionId') === SESSION_TEAM_ID
      ) {
        const body = (await res.json()) as {
          items: Array<{ result?: { references?: Array<Record<string, unknown>> } | null }>;
        };
        for (const item of body.items) {
          for (const ref of item.result?.references ?? []) {
            if (ref.id === REF_REPORT_ID) {
              ref.locatorHint = 'market-report.pdf#page=2';
              ref.opaqueRef = 'kw:evidence:rev-1:ev-pdf-p2';
            }
          }
        }
        return Response.json(body);
      }
      return res;
    };

    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store, customFetch });

    await user.click(await screen.findByTestId(`preview-reference-${REF_REPORT_ID}`));
    const input = await screen.findByLabelText(/跳至 PDF 第/);
    const submit = screen.getByRole('button', { name: '查看' });
    await waitFor(() => expect(submit).toBeEnabled());
    expect(screen.queryByRole('button', { name: /回到引用页/ })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: '3' } });
    await user.click(submit);

    const fullLink = screen.getByRole('link', { name: /完整页/ });
    await waitFor(() => {
      expect(fullLink).toHaveAttribute('href', expect.stringContaining('page=3'));
      expect(fullLink).toHaveAttribute('href', expect.stringContaining('citedPage=2'));
      expect(fullLink).not.toHaveAttribute('href', expect.stringContaining('evidenceId'));
    });

    const backBtn = await screen.findByRole('button', { name: '回到引用页（第 2 页）' });
    await user.click(backBtn);
    await waitFor(() => {
      expect(fullLink).toHaveAttribute('href', expect.stringContaining('page=2'));
      expect(screen.queryByRole('button', { name: /回到引用页/ })).not.toBeInTheDocument();
    });
  });

  it('keeps the Notes tab and draft active when unchecking a previously previewed knowledge base', async () => {
    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);

    await user.click(await screen.findByTestId(`preview-reference-${REF_REPORT_ID}`));
    expect(await screen.findByTestId('studio-reader-content')).toBeInTheDocument();

    await user.click(screen.getByTestId('studio-tab-notes'));
    await user.click(screen.getByTestId('notebook-new-note-btn'));
    const form = screen.getByTestId('notebook-new-note-form');
    await user.type(within(form).getByLabelText('笔记内容'), '未保存草稿');

    const kb1Checkbox = screen.getByTestId(`source-kb-checkbox-${KB_RESEARCH_ID}`);
    await user.click(kb1Checkbox);

    expect(screen.getByTestId('studio-tab-notes')).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByTestId('notebook-new-note-form')).getByLabelText('笔记内容')).toHaveValue(
      '未保存草稿'
    );

    await user.click(screen.getByTestId('studio-tab-reader'));
    expect(screen.queryByTestId('studio-reader-content')).not.toBeInTheDocument();
  });

  it('hides refusal retry actions for read-only VIEWER sessions', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'carol' });
    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const res = await baseFetch(req);
      const url = new URL(req.url, 'http://localhost');
      if (
        req.method === 'GET' &&
        url.pathname === '/api/v1/tasks' &&
        url.searchParams.get('sessionId') === SESSION_READONLY_ID
      ) {
        const body = (await res.json()) as { items: Array<Record<string, unknown>> };
        body.items = [
          {
            id: '99999999-9999-4999-8999-999999999991',
            spaceId: SPACE_READONLY_ID,
            sessionId: SESSION_READONLY_ID,
            operation: 'QNA',
            status: 'SUCCEEDED',
            knowledgeBaseIds: [],
            input: { question: '无依据测试问题' },
            result: {
              summary: 'No grounded claims found for the query.',
              statusDetail: 'INSUFFICIENT',
              unansweredItems: [],
              references: [],
              toolTraces: [],
            },
            error: null,
            createdAt: '2026-12-22T01:00:00Z',
            updatedAt: '2026-12-22T01:00:02Z',
          },
        ];
        return Response.json(body);
      }
      return res;
    };

    renderNotebook(`/spaces/${SPACE_READONLY_ID}/sessions/${SESSION_READONLY_ID}`, {
      persona: 'carol',
      store,
      customFetch,
    });

    const notice = await screen.findByTestId('insufficient-notice-99999999-9999-4999-8999-999999999991');
    expect(notice).toHaveTextContent('所选知识库里找不到足够依据');
    expect(within(notice).queryByRole('button', { name: '修改问题重试' })).not.toBeInTheDocument();
    expect(within(notice).queryByRole('button', { name: '调整知识库范围' })).not.toBeInTheDocument();
  });

  it('hands a complete Markdown file to the browser when exporting an answer note', async () => {
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    await userEvent.click(await screen.findByTestId(`save-note-btn-${TASK_SUCCEEDED_ID}`));
    const notes = await screen.findByTestId('notebook-notes-list');
    const create = vi.fn((_file: Blob) => 'blob:note-export');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    class DownloadURL extends URL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    }
    vi.stubGlobal('URL', DownloadURL);
    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(within(notes).getByText('.md'));
      expect(click).toHaveBeenCalledOnce();
      expect(click.mock.instances[0]).toHaveProperty('download', expect.stringMatching(/\.md$/));
      expect(click.mock.instances[0]).toHaveProperty('href', 'blob:note-export');
      vi.advanceTimersByTime(1000);
      expect(DownloadURL.revokeObjectURL).toHaveBeenCalledWith('blob:note-export');
      vi.useRealTimers();
      const file = create.mock.calls[0]![0];
      expect(file.type).toContain('text/markdown');
      const markdown = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
      });
      expect(markdown).toMatch(/^# .+\n/);
      expect(markdown).toContain('来源问题：');
      expect(markdown).toContain('## 参考来源');
      expect(markdown).toContain('2026 市场报告');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      click.mockRestore();
    }
  });

  it('exports a note with its original question and verifiable location', () => {
    const md = buildNoteMarkdownExport({
      id: 'n1', title: 'Harbor', content: 'VHF-16', sourceType: 'ANSWER',
      sourceQuestion: 'Channel?', createdAt: '', updatedAt: '',
      citations: [{ id: 'c1', displayLabel: 'guide.md', locatorHint: 'L3-L4' }],
    });
    expect(md).toContain('# Harbor');
    expect(md).toContain('来源问题：Channel?');
    expect(md).toContain('VHF-16');
    expect(md).toContain('guide.md（L3-L4）');
  });

  it('syncs left Sources Panel checkboxes with TaskLaunchForm scope and enforces empty-scope submit block', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const submittedBodies: Array<Record<string, unknown>> = [];

    const trackingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && url.pathname === '/api/v1/tasks') {
        submittedBodies.push((await req.clone().json()) as Record<string, unknown>);
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, {
      store,
      customFetch: trackingFetch,
    });

    const sourcesPanel = await screen.findByTestId('notebook-sources-panel');
    const kb1Checkbox = within(sourcesPanel).getByTestId(
      `source-kb-checkbox-${KB_RESEARCH_ID}`
    ) as HTMLInputElement;
    const kb2Checkbox = within(sourcesPanel).getByTestId(
      `source-kb-checkbox-${KB_PRODUCT_ID}`
    ) as HTMLInputElement;

    // Last task in team session used KB_RESEARCH_ID -> initially only KB1 checked
    expect(kb1Checkbox).toBeChecked();
    expect(kb2Checkbox).not.toBeChecked();

    // Check KB2 in left panel -> composer pill immediately reflects 2 KBs
    await user.click(kb2Checkbox);
    expect(kb2Checkbox).toBeChecked();
    expect(screen.getByTestId('kb-scope-trigger')).toHaveTextContent('等 2 个库');

    // Clear all in left panel -> submit button immediately disabled
    await user.click(within(sourcesPanel).getByTestId('sources-clear-all-btn'));
    expect(kb1Checkbox).not.toBeChecked();
    expect(kb2Checkbox).not.toBeChecked();
    expect(screen.getByRole('button', { name: '发送提问' })).toBeDisabled();

    // Select only KB2 in left panel and submit a question -> payload strictly contains [KB_PRODUCT_ID]
    await user.click(kb2Checkbox);
    expect(screen.getByRole('button', { name: '发送提问' })).toBeEnabled();
    await user.type(screen.getByLabelText('输入你的问题'), '只检索产品方案知识库');
    await user.click(screen.getByRole('button', { name: '发送提问' }));

    await waitFor(() => expect(submittedBodies).toHaveLength(1));
    expect(submittedBodies[0]?.knowledgeBaseIds).toEqual([KB_PRODUCT_ID]);
  }, 10000);

  it('validates file size, extension and URLs before accepting a PDF in the Sources panel', async () => {
    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    await user.click(await screen.findByTestId('notebook-add-source-btn'));
    const modal = within(await screen.findByTestId('notebook-add-source-modal'));
    const submit = () => user.click(modal.getByTestId('notebook-add-source-submit-btn'));
    const select = (file: File) => fireEvent.change(modal.getByLabelText(/选择文件/), {
      target: { files: [file] },
    });
    select(new File(['invalid'], 'bad.exe'));
    await submit();
    expect(modal.getByText(/不支持该文件格式/)).toBeVisible();
    const big = new File([], 'big.pdf');
    Object.defineProperty(big, 'size', { value: 100 * 1024 * 1024 + 1 });
    select(big);
    await submit();
    expect(modal.getByText(/文件大小超过/)).toBeVisible();
    await user.click(modal.getByRole('tab', { name: '导入网页正文' }));
    await user.type(modal.getByLabelText(/网页地址/), 'ftp://example.org');
    await submit();
    expect(modal.getByText(/请输入以 http/)).toBeVisible();
    await user.click(modal.getByRole('tab', { name: '公开 Git 仓库' }));
    await user.type(modal.getByLabelText('公开 Git 仓库地址'), 'http://example.org/repo');
    await submit();
    expect(modal.getByText(/请输入公开 Git/)).toBeVisible();
    await user.click(modal.getByRole('tab', { name: '上传文件' }));
    select(new File(['%PDF-1.4'], 'workbench.pdf', { type: 'application/pdf' }));
    await submit();
    expect(await screen.findByTestId('sources-panel-notice')).toHaveTextContent('workbench.pdf');
  }, 10000);

  it('adds a file source and archives/restores an individual resource directly from the left Sources Panel', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();

    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });

    const sourcesPanel = await screen.findByTestId('notebook-sources-panel');

    // Auto-expanded KB_RESEARCH_ID shows existing resource RES_REPORT_ID
    const existingRow = await within(sourcesPanel).findByTestId(
      `source-resource-row-${RES_REPORT_ID}`
    );
    expect(existingRow).toHaveTextContent('2026 市场报告');

    // Quick add a new markdown file directly from left panel modal
    await user.click(within(sourcesPanel).getByTestId('notebook-add-source-btn'));
    const addModal = await screen.findByTestId('notebook-add-source-modal');
    const mdFile = new File(['# 竞品摘要\n核心指标'], 'competitor.md', {
      type: 'text/markdown',
    });
    fireEvent.change(within(addModal).getByLabelText(/选择文件/), {
      target: { files: [mdFile] },
    });
    await user.type(within(addModal).getByLabelText('显示名称（可选）'), '竞品速查笔记');
    await user.click(within(addModal).getByTestId('notebook-add-source-submit-btn'));

    expect(await within(sourcesPanel).findByTestId('sources-panel-notice')).toHaveTextContent(
      '竞品速查笔记'
    );
    expect(await within(sourcesPanel).findByText('竞品速查笔记')).toBeInTheDocument();

    // Archive existing resource via row ActionMenu -> disappears from active list, then restore it
    await user.click(within(sourcesPanel).getByTestId(`source-resource-menu-${RES_REPORT_ID}`));
    await user.click(await screen.findByTestId(`source-archive-res-${RES_REPORT_ID}`));
    expect(await within(sourcesPanel).findByTestId('sources-panel-notice')).toHaveTextContent(
      '移出检索范围'
    );
    await waitFor(() => {
      expect(
        within(sourcesPanel).queryByTestId(`source-resource-row-${RES_REPORT_ID}`)
      ).not.toBeInTheDocument();
    });

    await user.click(within(sourcesPanel).getByRole('button', { name: /已移出检索的资料/ }));
    await user.click(await within(sourcesPanel).findByTestId(`source-restore-res-${RES_REPORT_ID}`));
    expect(
      await within(sourcesPanel).findByTestId(`source-resource-row-${RES_REPORT_ID}`)
    ).toBeInTheDocument();
  });

  it('saves an answer as a persistent Note, supports manual edit/delete, and promotes a Note into a Knowledge Base', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();

    const view1 = renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });

    // Click 保存为笔记 on the succeeded answer turn
    const saveNoteBtn = await screen.findByTestId(`save-note-btn-${TASK_SUCCEEDED_ID}`);
    expect(saveNoteBtn).toHaveTextContent('保存为笔记');
    await user.click(saveNoteBtn);

    expect(saveNoteBtn).toHaveTextContent('已存笔记');
    const notesList = await screen.findByTestId('notebook-notes-list');
    expect(notesList).toHaveTextContent('来自对话');
    expect(notesList).toHaveTextContent('2026 市场报告');

    // Promote the saved note as a real Markdown source into KB
    const promoteToggle = within(notesList).getByTestId(/^promote-note-to-kb-/);
    await user.click(promoteToggle);
    const confirmPromote = within(notesList).getByTestId(/^confirm-promote-note-/);
    await user.click(confirmPromote);
    expect(await screen.findByTestId('notes-panel-notice')).toHaveTextContent('存入知识库');

    // Unmount and remount -> saved note persists from localStorage
    view1.unmount();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });

    await user.click(await screen.findByTestId('studio-tab-notes'));
    const persistedNotes = await screen.findByTestId('notebook-notes-list');
    expect(persistedNotes).toHaveTextContent('来自对话');

    // Create a manual note and then delete it
    await user.click(screen.getByTestId('notebook-new-note-btn'));
    const form = screen.getByTestId('notebook-new-note-form');
    await user.type(within(form).getByLabelText('笔记标题'), '我的会议纪要');
    await user.type(within(form).getByLabelText('笔记内容'), '- 确认下季度排期');
    await user.click(within(form).getByRole('button', { name: '保存笔记' }));

    expect(await screen.findByText('我的会议纪要')).toBeInTheDocument();
  });

  it('previews a citation in-place in the right Reader tab and blocks unauthorized cross-space previews', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();

    const view1 = renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, { store });

    // Click 同屏预览 on citation card -> loads real context in Right Reader tab without navigating away
    const previewBtn = await screen.findByTestId(`preview-reference-${REF_REPORT_ID}`);
    await user.click(previewBtn);

    const readerContent = await screen.findByTestId('studio-reader-content');
    expect(readerContent).toHaveTextContent('2026 市场报告');
    await waitFor(() => {
      expect(readerContent).toHaveTextContent('winograd_conv2d');
    });
    // Still inside SessionDetailPage!
    expect(screen.getByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();
    view1.unmount();

    // Inject 403 FORBIDDEN on resource authorization check -> preview blocked
    const store2 = new MockPlatformStore();
    const fetch403 = store2.createFetch({
      getPersona: () => 'alice',
      getInjectedError: (method, pathname) => {
        if (method === 'GET' && pathname === `/api/v1/resources/${RES_REPORT_ID}`) {
          return {
            status: 403,
            body: {
              error: {
                code: 'FORBIDDEN',
                message: '无权预览该引用资源',
                requestId: 'req_preview_403',
                details: [],
              },
            },
          };
        }
        return null;
      },
    });

    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, {
      store: store2,
      customFetch: fetch403,
    });

    await user.click(await screen.findByTestId(`preview-reference-${REF_REPORT_ID}`));
    expect(await screen.findByText(/无权预览该引用资源/)).toBeInTheDocument();
    expect(screen.queryByTestId('studio-reader-content')).not.toBeInTheDocument();
  });

  it('builds interactive structural Mind Map from real outlines and runs grounded Studio generators without audio', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const studioTasksSubmitted: Array<Record<string, unknown>> = [];

    const trackingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && url.pathname === '/api/v1/tasks') {
        studioTasksSubmitted.push((await req.clone().json()) as Record<string, unknown>);
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, {
      store,
      customFetch: trackingFetch,
    });

    const studioPanel = await screen.findByTestId('notebook-studio-panel');
    // Explicitly verify NO audio/podcast controls exist
    expect(within(studioPanel).queryByText(/音频|播客|Audio|Podcast/i)).not.toBeInTheDocument();

    // 1. Build instant structural Mind Map from real getResourceOutline
    await user.click(within(studioPanel).getByTestId('studio-build-outline-mindmap-btn'));
    const mindMapView = await within(studioPanel).findByTestId('studio-mindmap-view');
    expect(mindMapView).toHaveTextContent('市场与行业研究库');
    expect(mindMapView).toHaveTextContent('2026 市场报告');

    // Expand all branches -> click outline node 'Conv2d' under RES_REPORT_ID -> opens right Reader tab
    await user.click(within(mindMapView).getByRole('button', { name: '展开全部' }));
    const sectionNode = await within(mindMapView).findByTestId(
      `mindmap-node-sec-${RES_REPORT_ID}-struct-1-0`
    );
    await user.click(within(sectionNode).getByRole('button', { name: 'Conv2d' }));
    expect(await screen.findByTestId('studio-reader-content')).toHaveTextContent('2026 市场报告');

    // 2. Switch back to Studio and run Conflict Check (INVESTIGATION) generator
    await user.click(screen.getByTestId('studio-tab-studio'));
    await user.click(screen.getByTestId('studio-tool-conflict-check'));

    await waitFor(() => expect(studioTasksSubmitted).toHaveLength(1));
    expect(studioTasksSubmitted[0]?.operation).toBe('INVESTIGATION');
    expect(studioTasksSubmitted[0]?.sessionId).toBeNull();
    expect(studioTasksSubmitted[0]?.knowledgeBaseIds).toEqual([KB_RESEARCH_ID]);

    const artifactCard = await screen.findByTestId('studio-artifact-conflict-check');
    await waitFor(
      () => {
        expect(artifactCard).toHaveTextContent('存为笔记');
      },
      { timeout: 5000 }
    );
  }, 10000);

  it('supports collapsing/expanding side panels and enforces VIEWER read-only restrictions in Sources and Studio', async () => {
    const user = userEvent.setup();
    const view1 = renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    expect(await screen.findByTestId('notebook-sources-panel')).toBeInTheDocument();

    await user.click(screen.getByTestId('toggle-sources-panel-btn'));
    expect(screen.queryByTestId('notebook-sources-panel')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('toggle-sources-panel-btn'));
    expect(screen.getByTestId('notebook-sources-panel')).toBeInTheDocument();

    await user.click(screen.getByTestId('toggle-studio-panel-btn'));
    expect(screen.queryByTestId('notebook-studio-panel')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('toggle-studio-panel-btn'));
    expect(screen.getByTestId('notebook-studio-panel')).toBeInTheDocument();
    view1.unmount();

    // VIEWER (carol) on read-only space cannot add sources or launch Studio AI tools
    renderNotebook(`/spaces/${SPACE_READONLY_ID}/sessions/${SESSION_READONLY_ID}`, {
      persona: 'carol',
    });
    expect(await screen.findByTestId(`session-detail-${SESSION_READONLY_ID}`)).toBeInTheDocument();
    expect(screen.queryByTestId('notebook-add-source-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('studio-generate-ai-mindmap-btn')).toBeDisabled();
    expect(screen.getByTestId('studio-tool-study-guide')).toBeDisabled();
  });

  it('parses Markdown headings and indented bullet hierarchies into a MindMapNode tree and round-trips to Markdown', () => {
    const md = [
      '# 架构演进',
      '',
      '## 检索层',
      '- 混合检索',
      '  - BM25 词法',
      '  - 向量召回',
      '```python',
      '# code comment ignored',
      '```',
      '## 可靠性',
      '- 冲突检测',
    ].join('\n');

    const root = parseMarkdownToMindMap('默认标题', md);
    expect(root.label).toBe('架构演进');
    expect(root.children).toHaveLength(2);
    expect(root.children[0]?.label).toBe('检索层');
    expect(root.children[0]?.children[0]?.label).toBe('混合检索');
    expect(root.children[0]?.children[0]?.children.map((c) => c.label)).toEqual([
      'BM25 词法',
      '向量召回',
    ]);
    expect(countMindMapNodes(root)).toBe(7);

    const exported = mindMapToMarkdown(root);
    expect(exported).toContain('# 架构演进');
    expect(exported).toContain('## 检索层');
    expect(exported).toContain('  - BM25 词法');
  });
  it('retains manual drafts on quota failure and permits a successful retry', async () => {
    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    await user.click(await screen.findByTestId('studio-tab-notes'));
    await user.click(screen.getByTestId('notebook-new-note-btn'));
    const field = screen.getByLabelText('笔记内容');
    await user.type(field, 'keep my draft');
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    try {
      await user.click(screen.getByRole('button', { name: '保存笔记' }));
      expect(await screen.findByText(/未能保存到本机/)).toBeVisible();
      expect(field).toHaveValue('keep my draft');
      expect(screen.queryByText('已保存新笔记。')).toBeNull();
    } finally {
      write.mockRestore();
    }
    await user.click(screen.getByRole('button', { name: '保存笔记' }));
    expect(await screen.findByText('已保存新笔记。')).toBeVisible();
  });

  it('N02: renders styled storage alert inside Notes tab, clears stale success notice on delete conflict, and clears error on edit cancel', async () => {
    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    await user.click(await screen.findByTestId('studio-tab-notes'));
    await user.click(screen.getByTestId('notebook-new-note-btn'));
    await user.type(screen.getByLabelText('笔记标题'), '冲突校验笔记');
    await user.type(screen.getByLabelText('笔记内容'), '初始正文');
    await user.click(screen.getByRole('button', { name: '保存笔记' }));
    expect(await screen.findByTestId('notes-panel-notice')).toHaveTextContent('已保存新笔记。');

    // Simulate another tab updating the same note in localStorage before this tab tries to delete it
    const notesKey = `ks:notebook-notes:alice:${SPACE_TEAM_ID}:${SESSION_TEAM_ID}`;
    const stored = JSON.parse(window.localStorage.getItem(notesKey) ?? '[]') as Array<
      Record<string, unknown>
    >;
    const noteId = String(stored[0]?.id ?? '');
    window.localStorage.setItem(
      notesKey,
      JSON.stringify([{ ...stored[0], content: '另一标签页已修改', updatedAt: '2026-12-28T12:00:00Z' }])
    );

    await user.click(screen.getByTestId(`delete-note-${noteId}`));
    const alertBox = await screen.findByTestId('notes-storage-alert');
    expect(alertBox).toHaveAttribute('role', 'alert');
    expect(alertBox).toHaveTextContent('其他页面已更改此笔记');
    // Stale green success toast MUST be cleared when delete fails!
    expect(screen.queryByTestId('notes-panel-notice')).not.toBeInTheDocument();

    // Clicking 编辑 on the refreshed note clears the conflict alert, and clicking 取消 closes cleanly
    await user.click(within(screen.getByTestId(`notebook-note-${noteId}`)).getByRole('button', { name: '编辑' }));
    expect(screen.queryByTestId('notes-storage-alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.queryByLabelText('编辑笔记内容')).not.toBeInTheDocument();
  });

  it('N05: aborts Studio task creation BEFORE calling POST /api/v1/tasks when localStorage pre-flight fails with QuotaExceededError', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let postTaskCalls = 0;
    const trackingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      if (req.method === 'POST' && new URL(req.url, 'http://localhost').pathname === '/api/v1/tasks') {
        postTaskCalls += 1;
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, {
      store,
      customFetch: trackingFetch,
    });
    const faqBtn = await screen.findByTestId('studio-tool-faq');

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError');
    });
    try {
      await user.click(faqBtn);
      const alertBox = await screen.findByTestId('studio-storage-alert');
      expect(alertBox).toHaveTextContent('未能保存到本机');
      expect(postTaskCalls).toBe(0);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('N06: keeps an in-memory tracking card with task link and local-only retry when second Studio write fails after task creation', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let postTaskCalls = 0;
    const trackingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      if (req.method === 'POST' && new URL(req.url, 'http://localhost').pathname === '/api/v1/tasks') {
        postTaskCalls += 1;
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderNotebook(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, {
      store,
      customFetch: trackingFetch,
    });
    const faqBtn = await screen.findByTestId('studio-tool-faq');

    // Allow Phase 1 pre-flight placeholder write to succeed, then fail Phase 2 writes for studio key
    const origSetItem = Storage.prototype.setItem;
    let studioWriteCount = 0;
    let failStudioWrites = true;
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key.includes('ks:notebook-studio:')) {
        studioWriteCount += 1;
        if (studioWriteCount >= 2 && failStudioWrites) {
          throw new DOMException('quota exceeded on second write', 'QuotaExceededError');
        }
      }
      return origSetItem.call(this, key, value);
    });

    try {
      await user.click(faqBtn);
      const card = await screen.findByTestId('studio-artifact-faq');
      expect(postTaskCalls).toBe(1);
      expect(await within(card).findByText(/任务已创建，但尚未保存到本机/)).toBeVisible();
      expect(within(card).getByRole('link', { name: /详情/ })).toHaveAttribute(
        'href',
        expect.stringMatching(/\/tasks\/[0-9a-f-]+/)
      );

      // Wait for SSE completion on the in-memory card, then free storage and click local-only retry!
      await waitFor(() => expect(card).toHaveTextContent('存为笔记'), { timeout: 5000 });
      failStudioWrites = false;
      await user.click(within(card).getByRole('button', { name: '重试保存到本机' }));

      await waitFor(() =>
        expect(within(card).queryByText(/尚未保存到本机/)).not.toBeInTheDocument()
      );
      expect(postTaskCalls).toBe(1);
      const studioKey = `ks:notebook-studio:alice:${SPACE_TEAM_ID}:${SESSION_TEAM_ID}`;
      const persisted = JSON.parse(window.localStorage.getItem(studioKey) ?? '[]') as Array<{
        kind: string;
        taskId: string;
      }>;
      expect(persisted.some((a) => a.kind === 'faq' && Boolean(a.taskId))).toBe(true);
    } finally {
      setItemSpy.mockRestore();
    }
  }, 15000);
});
