import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import type { ResultReferenceItem } from '../api/types';
import { ResourceExplorerPanel } from '../components/ResourceExplorerPanel';
import { AppProvider } from '../context/AppContext';
import {
  buildCitationJumpUrl,
  formatReadableFilePath,
  isInternalStagingPath,
  parseCitationLocation,
} from '../utils/citations';
import { buildNoteMarkdownExport, type NotebookNote } from '../utils/notebookNotes';
import { validateResourceDisplayName } from '../utils/resourceName';

const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';
const RES_FILE_ID = '66666666-6666-4666-8666-666666666601';

function renderApp(initialPath: string, store = new MockPlatformStore()) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AppProvider initialMode="mock" initialPersona="alice" mockStore={store}>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('Feedback fixes: displayName validation, grep table layout, and PDF citation naming', () => {
  it('validates legal owner/repo labels and rejects unsafe path names upfront', () => {
    for (const valid of [
      'octocat/Hello-World',
      'pallets/itsdangerous',
      'my_org/repo.v2-beta',
      'Hello-World',
      '计网笔记.pdf',
      '2026 市场报告',
    ]) {
      expect(validateResourceDisplayName(valid)).toBeNull();
    }

    for (const invalid of [
      '',
      '   ',
      '/etc/passwd',
      '../escape',
      'octocat/..',
      './Hello-World',
      'octocat/.',
      'a/b/c',
      'octocat//Hello-World',
      'octocat/',
      '/Hello-World',
      'octocat\\Hello-World',
      'C:\\repo\\demo',
      'C:repo',
      'bad\u0000name',
      'a'.repeat(201),
    ]) {
      expect(validateResourceDisplayName(invalid)).not.toBeNull();
    }
  });

  it('blocks illegal GitHub displayName before submit and accepts octocat/Hello-World', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();
    renderApp(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, store);

    await user.click(await screen.findByTestId('open-register-source-modal-btn'));
    const modal = await screen.findByTestId('register-source-modal');

    const nameInput = within(modal).getByLabelText('资料名称');
    const urlInput = within(modal).getByLabelText(/仓库地址/);

    // 1. Illegal multi-segment path rejected before submission
    fireEvent.change(nameInput, { target: { value: '../evil/repo' } });
    fireEvent.change(urlInput, { target: { value: 'https://github.com/octocat/Hello-World' } });
    fireEvent.submit(within(modal).getByRole('button', { name: '导入并建立索引' }).closest('form') as HTMLFormElement);

    const err1 = await within(modal).findByRole('alert');
    expect(err1).toHaveTextContent(/不能包含绝对路径、多级斜杠或首尾斜杠/);

    // 2. Backslash path rejected before submission
    fireEvent.change(nameInput, { target: { value: 'octocat\\Hello-World' } });
    fireEvent.submit(within(modal).getByRole('button', { name: '导入并建立索引' }).closest('form') as HTMLFormElement);

    const err2 = await within(modal).findByRole('alert');
    expect(err2).toHaveTextContent(/不能包含反斜杠或盘符路径/);

    // 3. Safe owner/repo name accepted cleanly
    fireEvent.change(nameInput, { target: { value: 'octocat/Hello-World' } });
    fireEvent.submit(within(modal).getByRole('button', { name: '导入并建立索引' }).closest('form') as HTMLFormElement);

    expect(await screen.findByTestId('resource-action-notice')).toHaveTextContent(
      '已导入代码仓库「octocat/Hello-World」'
    );
    expect(await screen.findByRole('link', { name: 'octocat/Hello-World' })).toBeInTheDocument();
  });

  it('blocks illegal displayName in ResourceDetailPage rename modal before submit', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();
    renderApp(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_FILE_ID}`,
      store
    );

    expect(await screen.findByTestId(`resource-detail-${RES_FILE_ID}`)).toBeInTheDocument();
    await user.click(screen.getByTestId('open-manage-resource-modal-btn'));
    const modal = await screen.findByTestId('manage-resource-modal');
    const renameInput = within(modal).getByLabelText('资料名称');

    await user.clear(renameInput);
    await user.type(renameInput, 'a/b/c');
    await user.click(within(modal).getByRole('button', { name: '保存名称' }));

    expect(await within(modal).findByTestId('rename-display-name-error')).toHaveTextContent(
      /owner\/repo/
    );
  });

  it('renders grep table with fixed column structure and preserves context jump', async () => {
    const user = userEvent.setup();
    const readContext = vi.fn().mockResolvedValue({
      resourceId: RES_FILE_ID,
      relativePath: 'functions.py',
      mode: 'surrounding',
      truncated: false,
      passages: [
        {
          chunkId: 'chunk-1',
          evidenceId: 'ev-cuda-1',
          relativePath: 'functions.py',
          isParent: false,
          locator: { kind: 'python', path: 'functions.py', line_start: 100, line_end: 105 },
          text: 'def _cuda_backend_enabled():\n    return True',
        },
      ],
    });
    const grepText = vi.fn().mockResolvedValue({
      resourceId: RES_FILE_ID,
      pattern: '_cuda_backend_enabled',
      regex: false,
      totalMatches: 2,
      truncated: false,
      matches: [
        {
          documentId: 'doc-1',
          relativePath: 'functions.py',
          lineNumber: 102,
          lineText:
            'if _cuda_backend_enabled() and very_long_feature_flag_configuration_expression_to_force_overflow_check(x, y, z):',
          contextBefore: ['# check cuda backend availability'],
          contextAfter: ['    return fast_path(x)'],
          evidenceId: 'ev-cuda-1',
          revisionId: 'abcdef1234567890',
        },
        {
          documentId: 'doc-1',
          relativePath: 'functions.py',
          lineNumber: 245,
          lineText: 'return _cuda_backend_enabled()',
          contextBefore: [],
          contextAfter: [],
          evidenceId: 'ev-cuda-2',
          revisionId: null,
        },
      ],
    });

    render(
      <ResourceExplorerPanel
        resourceId={RES_FILE_ID}
        resourceDisplayName="functions.py"
        revisions={[]}
        getOutline={vi.fn()}
        readContext={readContext}
        grepText={grepText}
        traceCallGraph={vi.fn()}
      />
    );

    await user.click(screen.getByTestId('explorer-tab-grep'));
    fireEvent.change(screen.getByLabelText('精确搜索词或正则表达式 (pattern)'), {
      target: { value: '_cuda_backend_enabled' },
    });
    await user.click(screen.getByTestId('explorer-grep-submit'));

    const table = await screen.findByTestId('explorer-grep-table');
    const cols = table.querySelectorAll('colgroup col');
    expect(cols).toHaveLength(3);
    expect(table).toHaveTextContent('functions.py');
    expect(table).toHaveTextContent(':L102');

    // Clicking "查看上下文" jumps to context tab and calls readContext with exact evidenceId
    const jumpBtns = within(table).getAllByRole('button', { name: '查看上下文' });
    await user.click(jumpBtns[0]!);

    expect(readContext).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'surrounding', evidenceId: 'ev-cuda-1' }),
      expect.any(AbortSignal)
    );
    expect(await screen.findByTestId('explorer-context-result')).toHaveTextContent(
      'def _cuda_backend_enabled()'
    );
  });

  it('replaces KW internal staging filenames (document.pdf etc.) with user displayLabel while preserving jump path', () => {
    expect(isInternalStagingPath('document.pdf')).toBe(true);
    expect(isInternalStagingPath('DOCUMENT.PDF')).toBe(true);
    expect(isInternalStagingPath('document.md')).toBe(true);
    expect(isInternalStagingPath('document.docx')).toBe(true);
    expect(isInternalStagingPath('document.txt')).toBe(true);
    expect(isInternalStagingPath('web-page.html')).toBe(true);
    expect(isInternalStagingPath('docs/document.pdf')).toBe(false);
    expect(isInternalStagingPath('functions.py')).toBe(false);

    expect(formatReadableFilePath('document.pdf', '计网笔记.pdf')).toBe('计网笔记.pdf');
    expect(formatReadableFilePath('docs/document.pdf', '代码仓库')).toBe('docs/document.pdf');

    const pdfRef: ResultReferenceItem = {
      id: 'ref-pdf-1',
      referenceType: 'EVIDENCE_SUMMARY',
      knowledgeBaseId: KB_RESEARCH_ID,
      resourceId: RES_FILE_ID,
      resourceVersionId: null,
      displayLabel: '计网笔记.pdf',
      excerptSummary: '计算机网络五层体系结构',
      locatorHint: 'document.pdf#page=1',
      opaqueRef: 'kw:evidence:gen-1:ev-pdf-1',
      authorizationRequired: true,
      isHistorical: false,
      sourceRevisionId: null,
      commitSha: null,
    };

    const parsed = parseCitationLocation(pdfRef);
    expect(parsed.fileName).toBe('计网笔记.pdf');
    expect(parsed.displayHeader).toBe('计网笔记.pdf · 第 1 页');
    expect(parsed.filePath).toBe('document.pdf');
    expect(parsed.page).toBe(1);

    const jumpUrl = buildCitationJumpUrl(SPACE_TEAM_ID, pdfRef);
    expect(jumpUrl).toContain('path=document.pdf');
    expect(jumpUrl).toContain('page=1');

    const note: NotebookNote = {
      id: 'note-1',
      title: '计网复习',
      content: '网络核心转发分组',
      sourceType: 'STUDIO',
      citations: [
        {
          id: 'ref-pdf-1',
          displayLabel: '计网笔记.pdf',
          locatorHint: 'document.pdf#page=1',
        },
      ],
      createdAt: '2026-12-29T15:00:00Z',
      updatedAt: '2026-12-29T15:00:00Z',
    };
    const md = buildNoteMarkdownExport(note);
    expect(md).toContain('- 计网笔记.pdf（第 1 页）');
    expect(md).not.toContain('document.pdf');
  });

  it('shows real PDF displayName instead of document.pdf in ResourceDetailPage citation banner, passage header, and outline', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const patchedFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === `/api/v1/resources/${RES_FILE_ID}` && req.method === 'GET') {
        const orig = await baseFetch(req);
        const body = (await orig.json()) as Record<string, unknown>;
        return new Response(JSON.stringify({ ...body, agentSyncStatus: 'SYNCED' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.pathname === `/api/v1/resources/${RES_FILE_ID}/context/read`) {
        return new Response(
          JSON.stringify({
            resourceId: RES_FILE_ID,
            relativePath: 'document.pdf',
            mode: 'range',
            truncated: false,
            passages: [
              {
                chunkId: 'chunk-p1',
                evidenceId: 'ev-p1',
                relativePath: 'document.pdf',
                isParent: false,
                locator: { kind: 'pdf', page: 1, block: 0 },
                text: '第 1 页核心网络笔记内容',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.pathname === `/api/v1/resources/${RES_FILE_ID}/outline`) {
        return new Response(
          JSON.stringify({
            resourceId: RES_FILE_ID,
            totalDocuments: 1,
            documents: [
              {
                documentId: 'doc-pdf-1',
                relativePath: 'document.pdf',
                sourceKind: 'pdf',
                pageCount: 65,
                lineCount: null,
                entries: [
                  {
                    structureId: 's-1',
                    kind: 'pdf_page',
                    title: '第 1 页概述',
                    level: 1,
                    page: 1,
                    lineStart: null,
                    lineEnd: null,
                    qualname: null,
                    evidenceId: 'ev-p1',
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return baseFetch(req);
    };

    render(
      <MemoryRouter
        initialEntries={[
          `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_FILE_ID}?tab=content&path=document.pdf&page=1&evidenceId=ev-p1`,
        ]}
      >
        <AppProvider initialMode="mock" initialPersona="alice" mockStore={store} customFetch={patchedFetch}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const banner = await screen.findByTestId('citation-target-banner');
    expect(banner).toHaveTextContent('2026 市场报告 · 第 1 页');
    expect(banner).not.toHaveTextContent('document.pdf');

    const contentCard = await screen.findByTestId('citation-target-content');
    expect(contentCard).toHaveTextContent('文件：2026 市场报告');
    expect(contentCard).not.toHaveTextContent('document.pdf');
    expect(await screen.findByText('第 1 页概述')).toBeInTheDocument();
    expect(screen.queryByText('document.pdf')).not.toBeInTheDocument();
  });
});
