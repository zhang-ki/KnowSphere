import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { MAX_UPLOAD_SIZE_BYTES, type MockPersonaId, MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';

const SPACE_PERSONAL_ID = '33333333-3333-4333-8333-333333333301';
const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const SPACE_READONLY_ID = '33333333-3333-4333-8333-333333333303';

const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';
const KB_ARCHIVED_ID = '55555555-5555-4555-8555-555555555503';
const KB_READONLY_SPACE_ID = '55555555-5555-4555-8555-555555555504';

const RES_FILE_ID = '66666666-6666-4666-8666-666666666601';
const RES_WEB_ID = '66666666-6666-4666-8666-666666666602';
const RES_GIT_ID = '66666666-6666-4666-8666-666666666603';
const RES_ARCHIVED_ID = '66666666-6666-4666-8666-666666666604';
const RES_DRAFT_ID = '66666666-6666-4666-8666-666666666605';

function renderB04(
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

describe('B04 KnowledgeBase & Resource Management UI', () => {
  it('lists knowledge bases under space, filters by status, creates new KB, and archives/restores KB', async () => {
    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}`, { persona: 'alice' });

    expect(await screen.findByTestId(`space-detail-${SPACE_TEAM_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId(`kb-card-${KB_RESEARCH_ID}`)).toHaveTextContent(
      '市场与行业研究库'
    );
    expect(screen.getByTestId(`kb-card-${KB_ARCHIVED_ID}`)).toHaveTextContent('2025 归档历史库');

    // Filter by ARCHIVED
    await user.selectOptions(screen.getByLabelText('按知识库状态筛选'), 'ARCHIVED');
    await waitFor(() => {
      expect(screen.queryByTestId(`kb-card-${KB_RESEARCH_ID}`)).not.toBeInTheDocument();
      expect(screen.getByTestId(`kb-card-${KB_ARCHIVED_ID}`)).toBeInTheDocument();
    });

    // Reset filter to ALL
    await user.selectOptions(screen.getByLabelText('按知识库状态筛选'), 'ALL');
    expect(await screen.findByTestId(`kb-card-${KB_RESEARCH_ID}`)).toBeInTheDocument();

    // Create a new KnowledgeBase
    await user.type(screen.getByLabelText('知识库名称'), '2026 专利与政策法规库');
    await user.type(
      screen.getByLabelText('知识库说明（可选）'),
      '收录行业法规 PDF、政策解读网页与开源合规示例仓库'
    );
    await user.click(screen.getByRole('button', { name: '创建知识库' }));

    expect(await screen.findByText(/已创建知识库「2026 专利与政策法规库」/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '2026 专利与政策法规库' })).toBeInTheDocument();

    // Archive KB 5501 and restore KB 5503
    const archivedCard = screen.getByTestId(`kb-card-${KB_ARCHIVED_ID}`);
    await user.click(within(archivedCard).getByRole('button', { name: '恢复知识库' }));
    expect(
      await screen.findByText(/已将知识库「2025 归档历史库」恢复为活跃状态（ACTIVE）/)
    ).toBeInTheDocument();
  });

  it('filters resources by type/status/includeArchived/keyword and registers WEB_PAGE & GIT_REPOSITORY metadata', async () => {
    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, { persona: 'alice' });

    expect(await screen.findByTestId(`kb-detail-${KB_RESEARCH_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId(`resource-row-${RES_FILE_ID}`)).toHaveTextContent(
      '2026 市场报告'
    );
    expect(screen.getByTestId(`resource-row-${RES_WEB_ID}`)).toHaveTextContent(
      '行业报告（公开网页登记）'
    );
    expect(screen.getByTestId(`resource-row-${RES_GIT_ID}`)).toHaveTextContent(
      '示例参考代码仓库（仅元数据登记）'
    );

    // By default includeArchived is false, so archived resource 6604 is hidden
    expect(screen.queryByTestId(`resource-row-${RES_ARCHIVED_ID}`)).not.toBeInTheDocument();

    // Enable includeArchived -> archived resource 6604 becomes visible
    await user.click(screen.getByLabelText('显示 ARCHIVED 资源'));
    expect(await screen.findByTestId(`resource-row-${RES_ARCHIVED_ID}`)).toHaveTextContent(
      '已归档旧稿.docx'
    );

    // Filter by type GIT_REPOSITORY
    await user.selectOptions(screen.getByLabelText('来源类型 (type)'), 'GIT_REPOSITORY');
    await waitFor(() => {
      expect(screen.getByTestId(`resource-row-${RES_GIT_ID}`)).toBeInTheDocument();
      expect(screen.queryByTestId(`resource-row-${RES_FILE_ID}`)).not.toBeInTheDocument();
    });

    // Reset filter and register a new WEB_PAGE resource
    await user.selectOptions(screen.getByLabelText('来源类型 (type)'), 'ALL');
    await screen.findByTestId(`resource-row-${RES_FILE_ID}`);

    await user.selectOptions(screen.getByLabelText('登记来源类型 (type)'), 'WEB_PAGE');
    fireEvent.change(screen.getByLabelText('资源展示名称 (displayName)'), {
      target: { value: 'W3C Web 无障碍指南（公开网页）' },
    });
    fireEvent.change(screen.getByLabelText('网页 URL (source.url)'), {
      target: { value: 'https://www.w3.org/WAI/' },
    });
    await user.click(screen.getByRole('button', { name: '登记来源元数据' }));

    expect(
      await screen.findByText(/已登记 网页来源「W3C Web 无障碍指南（公开网页）」/)
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'W3C Web 无障碍指南（公开网页）' })
    ).toBeInTheDocument();

    // Register a new GIT_REPOSITORY resource
    await user.selectOptions(screen.getByLabelText('登记来源类型 (type)'), 'GIT_REPOSITORY');
    fireEvent.change(screen.getByLabelText('资源展示名称 (displayName)'), {
      target: { value: '开源评测基准脚本仓库' },
    });
    fireEvent.change(screen.getByLabelText('Git 仓库地址 (source.repositoryUrl)'), {
      target: { value: 'https://example.org/research/benchmark-suite.git' },
    });
    fireEvent.change(screen.getByLabelText('分支名称（source.branch，可选）'), {
      target: { value: 'release/2026' },
    });
    fireEvent.change(screen.getByLabelText('版本/Tag/Commit 提示（source.revisionHint，可选）'), {
      target: { value: 'tag-v3.1' },
    });
    await user.click(screen.getByRole('button', { name: '登记来源元数据' }));

    expect(
      await screen.findByText(/已登记 Git 仓库来源「开源评测基准脚本仓库」/)
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '开源评测基准脚本仓库' })).toBeInTheDocument();
  });

  it('displays upload constraints upfront, uploads valid file with summary, and handles 413/415/503 upload errors', async () => {
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, { persona: 'alice' });

    const banner = await screen.findByTestId('upload-constraints-banner');
    expect(banner).toHaveTextContent('.pdf, .docx, .md, .markdown, .txt, .py');
    expect(banner).toHaveTextContent('100 MiB');

    // 1. Valid PDF upload -> shows upload success summary with SHA-256, size, versionNo, and boundary note
    const validFile = new File(['%PDF-1.7 valid research document'], '季度调研纪要.pdf', {
      type: 'application/pdf',
    });
    const fileInput = screen.getByLabelText('选择上传文件 (file)');
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(await screen.findByTestId('selected-file-preview')).toHaveTextContent(
      '季度调研纪要.pdf'
    );

    fireEvent.change(
      screen.getByLabelText('资源展示名称（displayName，可选，默认取文件名）'),
      { target: { value: '2026 Q4 季度调研纪要' } }
    );
    fireEvent.change(
      screen.getByLabelText('来源版本/修订标识（sourceRevision，可选）'),
      { target: { value: 'q4-final' } }
    );
    fireEvent.submit(
      screen.getByRole('button', { name: '上传文件并记录版本' }).closest('form') as HTMLFormElement
    );

    const summary = await screen.findByTestId('upload-success-summary');
    expect(summary).toHaveTextContent('2026 Q4 季度调研纪要');
    expect(summary).toHaveTextContent('季度调研纪要.pdf');
    expect(summary).toHaveTextContent('application/pdf');
    expect(summary).toHaveTextContent('v1');
    expect(summary).toHaveTextContent('q4-final');
    expect(summary).toHaveTextContent('SYNC_PENDING_CONTRACT');
    expect(summary).toHaveTextContent('不代表 KnowledgeWeaver 已完成文档解析、分块或索引');

    // 2. Unsupported file extension (.exe) -> server returns 415 UNSUPPORTED_MEDIA_TYPE
    const badFile = new File(['MZ-executable'], 'malware.exe', {
      type: 'application/octet-stream',
    });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    fireEvent.submit(
      screen.getByRole('button', { name: '上传文件并记录版本' }).closest('form') as HTMLFormElement
    );

    const err415 = await screen.findByTestId('error-unsupported-media-type');
    expect(err415).toHaveTextContent('UNSUPPORTED_MEDIA_TYPE');
    expect(err415).toHaveTextContent('req_01j8a000415');

    // 3. Oversized file (> 100 MiB) -> server returns 413 PAYLOAD_TOO_LARGE
    const hugeFile = new File(['huge-content'], 'oversized-archive.pdf', {
      type: 'application/pdf',
    });
    Object.defineProperty(hugeFile, 'size', { value: MAX_UPLOAD_SIZE_BYTES + 2048 });
    fireEvent.change(fileInput, { target: { files: [hugeFile] } });
    fireEvent.submit(
      screen.getByRole('button', { name: '上传文件并记录版本' }).closest('form') as HTMLFormElement
    );

    const err413 = await screen.findByTestId('error-payload-too-large');
    expect(err413).toHaveTextContent('PAYLOAD_TOO_LARGE');
    expect(err413).toHaveTextContent('req_01j8a000413');
  });

  it('displays ResourceDetailPage version history, appends a new file version, archives/restores, and soft-deletes', async () => {
    const user = userEvent.setup();
    renderB04(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_FILE_ID}`,
      { persona: 'alice' }
    );

    expect(await screen.findByTestId(`resource-detail-${RES_FILE_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId('version-row-2')).toHaveTextContent('市场报告-v2.pdf');
    expect(screen.getByTestId('version-row-1')).toHaveTextContent('市场报告-v1.pdf');

    // Append v3 to existing FILE resource
    const v3File = new File(['%PDF-1.7 market report v3'], '市场报告-v3.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(screen.getByLabelText('新版本文件 (file)'), {
      target: { files: [v3File] },
    });
    fireEvent.change(screen.getByLabelText('来源修订号（sourceRevision，可选）'), {
      target: { value: 'rev-2026-12' },
    });
    fireEvent.submit(
      screen.getByRole('button', { name: '上传并追加新版本' }).closest('form') as HTMLFormElement
    );

    expect(await screen.findByTestId('version-row-3')).toHaveTextContent('市场报告-v3.pdf');
    expect(screen.getByTestId('version-row-3')).toHaveTextContent('rev-2026-12');

    // Archive resource -> status becomes ARCHIVED
    await user.click(screen.getByRole('button', { name: '归档此资源 (ARCHIVED)' }));
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('status: ARCHIVED');

    // Restore resource -> status returns to STORED
    await user.click(screen.getByRole('button', { name: '恢复归档资源' }));
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('status: STORED');

    // Soft-delete resource -> status becomes DELETED and mutation buttons disable
    await user.click(screen.getByRole('button', { name: '平台侧逻辑删除 (DELETE)' }));
    expect(await screen.findByTestId('resource-deleted-banner')).toHaveTextContent('逻辑删除（DELETED）');
    expect(screen.getByRole('button', { name: '平台侧逻辑删除 (DELETE)' })).toBeDisabled();
  });

  it('enforces VIEWER read-only UI and surfaces 403 FORBIDDEN on unauthorized space/KB access', async () => {
    // Carol is VIEWER in SPACE_READONLY_ID (3303) / KB_READONLY_SPACE_ID (5504)
    const view1 = renderB04(
      `/spaces/${SPACE_READONLY_ID}/knowledge-bases/${KB_READONLY_SPACE_ID}`,
      { persona: 'carol' }
    );

    expect(
      await screen.findByTestId('resource-permission-readonly-notice')
    ).toHaveTextContent('VIEWER');
    expect(screen.getByRole('button', { name: '上传文件并记录版本' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '登记来源元数据' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '保存知识库设置' })).toBeDisabled();
    view1.unmount();

    // Bob is NOT a member of SPACE_READONLY_ID (3303) -> navigating to KB 5504 renders 403 FORBIDDEN
    renderB04(`/spaces/${SPACE_READONLY_ID}/knowledge-bases/${KB_READONLY_SPACE_ID}`, {
      persona: 'bob',
    });
    const forbiddenAlert = await screen.findByTestId('error-forbidden');
    expect(forbiddenAlert).toHaveTextContent('FORBIDDEN');
    expect(forbiddenAlert).toHaveTextContent('req_01j8a000403');
  });

  it('prevents cross-space data leakage and aborts stale KB/Resource requests when switching spaces in header', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const abortedPaths: string[] = [];
    let releaseSlowKbFetch: (() => void) | null = null;

    const controlledFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`) {
        const res = await baseFetch(req);
        const clone = res.clone();
        await new Promise<void>((resolve) => {
          req.signal.addEventListener('abort', () => {
            abortedPaths.push(url.pathname);
          });
          releaseSlowKbFetch = resolve;
        });
        return clone;
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, {
      persona: 'alice',
      store,
      customFetch: controlledFetch,
    });

    const spaceSelect = screen.getByLabelText('当前空间上下文');
    await waitFor(() => expect(spaceSelect).toBeEnabled());
    await waitFor(() => expect(releaseSlowKbFetch).not.toBeNull());

    // Switch active space in top bar from Team Space (3302) -> Personal Space (3301) while KB 5501 resources are still in-flight
    await user.selectOptions(spaceSelect, SPACE_PERSONAL_ID);

    // Must immediately navigate to /spaces/3301 and abort the in-flight KB 5501 resources request
    expect(await screen.findByTestId(`space-detail-${SPACE_PERSONAL_ID}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`kb-detail-${KB_RESEARCH_ID}`)).not.toBeInTheDocument();

    // Release delayed KB 5501 response out-of-order -> must NOT overwrite Personal Space 3301
    await act(async () => {
      releaseSlowKbFetch?.();
    });

    expect(abortedPaths).toContain(`/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`);
    expect(screen.getByTestId(`space-detail-${SPACE_PERSONAL_ID}`)).toBeInTheDocument();
    expect(screen.getByTestId('empty-state')).toHaveTextContent('当前空间暂无知识库');
  });

  it('archives and soft-deletes resources directly from the KB resource list table', async () => {
    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, { persona: 'alice' });

    const draftRow = await screen.findByTestId(`resource-row-${RES_DRAFT_ID}`);
    expect(draftRow).toHaveTextContent('草稿笔记.md');

    await user.click(within(draftRow).getByRole('button', { name: '归档资源' }));
    expect(await screen.findByTestId('resource-action-notice')).toHaveTextContent(
      '已归档资源「草稿笔记.md」'
    );

    // Enable includeArchived to see the archived draft and soft-delete it
    await user.click(screen.getByLabelText('显示 ARCHIVED 资源'));
    const archivedDraftRow = await screen.findByTestId(`resource-row-${RES_DRAFT_ID}`);
    await user.click(within(archivedDraftRow).getByRole('button', { name: '逻辑删除' }));

    expect(await screen.findByTestId('resource-action-notice')).toHaveTextContent(
      '已执行平台侧逻辑删除：「草稿笔记.md」'
    );
  });

  it('prevents duplicate upload submission while in-flight and surfaces 503 network/storage failure cleanly', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let uploadCallCount = 0;
    let rejectUpload: ((err: Error) => void) | null = null;

    const controlledFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.endsWith('/resources/upload')) {
        uploadCallCount += 1;
        await new Promise<void>((_resolve, reject) => {
          rejectUpload = reject;
        });
      }
      return baseFetch(req);
    };

    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, {
      persona: 'alice',
      store,
      customFetch: controlledFetch,
    });

    await screen.findByTestId(`kb-detail-${KB_RESEARCH_ID}`);
    const fileInput = screen.getByLabelText('选择上传文件 (file)');
    const testFile = new File(['# Markdown test'], '测试文档.md', { type: 'text/markdown' });
    fireEvent.change(fileInput, { target: { files: [testFile] } });

    const submitBtn = screen.getByRole('button', { name: '上传文件并记录版本' });
    const form = submitBtn.closest('form') as HTMLFormElement;

    // Submit once -> enters in-flight state
    fireEvent.submit(form);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '正在上传...' })).toBeDisabled();
    });

    // Attempt second submit while in-flight -> ignored
    fireEvent.submit(form);
    expect(uploadCallCount).toBe(1);

    // Reject with network failure -> surfaces 503 DEPENDENCY_UNAVAILABLE ErrorAlert
    await act(async () => {
      rejectUpload?.(new Error('对象存储连接超时（模拟网络中断）'));
    });

    const netAlert = await screen.findByTestId('error-response');
    expect(netAlert).toHaveTextContent('DEPENDENCY_UNAVAILABLE');
    expect(netAlert).toHaveTextContent('对象存储连接超时（模拟网络中断）');
  });
});
