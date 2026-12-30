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
    await user.click(screen.getByLabelText('知识库名称'));
    await user.paste('2026 专利与政策法规库');
    await user.click(screen.getByLabelText('简介（可选）'));
    await user.paste('收录行业法规 PDF、政策解读网页与开源合规示例仓库');
    await user.click(screen.getByRole('button', { name: '创建知识库' }));

    expect(await screen.findByText(/已创建知识库「2026 专利与政策法规库」/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '2026 专利与政策法规库' })).toBeInTheDocument();

    // Restore archived KB 5503
    const archivedCard = screen.getByTestId(`kb-card-${KB_ARCHIVED_ID}`);
    await user.click(within(archivedCard).getByRole('button', { name: '恢复' }));
    expect(await screen.findByText(/已恢复知识库「2025 归档历史库」/)).toBeInTheDocument();
  });

  it('filters resources by type/status/includeArchived/keyword and registers WEB_PAGE & GIT_REPOSITORY via modal', async () => {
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
    await user.click(screen.getByLabelText('包含已归档'));
    expect(await screen.findByTestId(`resource-row-${RES_ARCHIVED_ID}`)).toHaveTextContent(
      '已归档旧稿.docx'
    );

    // Filter by type GIT_REPOSITORY
    await user.selectOptions(screen.getByLabelText('类型'), 'GIT_REPOSITORY');
    await waitFor(() => {
      expect(screen.getByTestId(`resource-row-${RES_GIT_ID}`)).toBeInTheDocument();
      expect(screen.queryByTestId(`resource-row-${RES_FILE_ID}`)).not.toBeInTheDocument();
    });

    // Reset filter and open register modal for WEB_PAGE
    await user.selectOptions(screen.getByLabelText('类型'), 'ALL');
    await screen.findByTestId(`resource-row-${RES_FILE_ID}`);

    await user.click(screen.getByTestId('open-register-source-modal-btn'));
    const modal = await screen.findByTestId('register-source-modal');
    await user.selectOptions(within(modal).getByLabelText('导入类型'), 'WEB_PAGE');
    fireEvent.change(within(modal).getByLabelText('资料名称'), {
      target: { value: 'W3C Web 无障碍指南（公开网页）' },
    });
    fireEvent.change(within(modal).getByLabelText('网页地址'), {
      target: { value: 'https://www.w3.org/WAI/' },
    });
    await user.click(within(modal).getByRole('button', { name: '保存链接' }));

    expect(
      await screen.findByText(/已保存网页链接「W3C Web 无障碍指南（公开网页）」/)
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'W3C Web 无障碍指南（公开网页）' })
    ).toBeInTheDocument();

    // Register a new GIT_REPOSITORY resource
    await user.click(screen.getByTestId('open-register-source-modal-btn'));
    const modal2 = await screen.findByTestId('register-source-modal');
    await user.selectOptions(within(modal2).getByLabelText('导入类型'), 'GIT_REPOSITORY');
    fireEvent.change(within(modal2).getByLabelText('资料名称'), {
      target: { value: '开源评测基准脚本仓库' },
    });
    fireEvent.change(within(modal2).getByLabelText(/仓库地址/), {
      target: { value: 'https://example.org/research/benchmark-suite.git' },
    });
    fireEvent.change(within(modal2).getByLabelText(/分支 \/ 标签 \/ Commit/), {
      target: { value: 'release/2026' },
    });
    await user.click(within(modal2).getByRole('button', { name: '导入并建立索引' }));

    expect(
      await screen.findByText(/已导入代码仓库「开源评测基准脚本仓库」/)
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '开源评测基准脚本仓库' })).toBeInTheDocument();
  });

  it('imports webpage content separately from bookmarks and exposes the original page and reimport', async () => {
    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`);
    await user.click(await screen.findByTestId('open-register-source-modal-btn'));
    const modal = await screen.findByTestId('register-source-modal');
    await user.selectOptions(within(modal).getByLabelText('导入类型'), 'WEB_IMPORT');
    const address = 'https://example.org/public-guide';
    await user.type(within(modal).getByLabelText('网页地址'), address);
    await user.click(within(modal).getByRole('button', { name: '导入并建立索引' }));
    await user.click(await screen.findByRole('link', { name: 'example.org' }));
    expect(await screen.findByRole('link', { name: '打开原网页' })).toHaveAttribute('href', address);
    expect(screen.getByRole('button', { name: '重新导入' })).toBeEnabled();
    expect(screen.getByText('可以提问')).toBeInTheDocument();
  });

  it('displays upload constraints in modal, uploads valid file with indexing status, and handles 413/415 upload errors', async () => {
    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, { persona: 'alice' });

    await screen.findByTestId(`kb-detail-${KB_RESEARCH_ID}`);
    await user.click(screen.getByTestId('open-upload-file-modal-btn'));
    const modal = await screen.findByTestId('upload-file-modal');

    const banner = within(modal).getByTestId('upload-constraints-banner');
    expect(banner).toHaveTextContent('PDF');
    expect(banner).toHaveTextContent('100 MiB');

    // 1. Valid PDF upload -> closes modal, shows friendly indexing notice and adds row
    const validFile = new File(['%PDF-1.7 valid research document'], '季度调研纪要.pdf', {
      type: 'application/pdf',
    });
    const fileInput = within(modal).getByLabelText('选择文件');
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(await within(modal).findByTestId('selected-file-preview')).toHaveTextContent(
      '季度调研纪要.pdf'
    );

    fireEvent.change(within(modal).getByLabelText(/展示名称/), {
      target: { value: '2026 Q4 季度调研纪要' },
    });
    fireEvent.submit(within(modal).getByRole('button', { name: '开始上传' }).closest('form') as HTMLFormElement);

    expect(
      await screen.findByTestId('resource-action-notice')
    ).toHaveTextContent('「2026 Q4 季度调研纪要」上传完成，正在建立索引');
    expect(await screen.findByRole('link', { name: '2026 Q4 季度调研纪要' })).toBeInTheDocument();

    // 2. Unsupported file extension (.exe) -> server returns 415 UNSUPPORTED_MEDIA_TYPE
    await user.click(screen.getByTestId('open-upload-file-modal-btn'));
    const modal2 = await screen.findByTestId('upload-file-modal');
    const badFile = new File(['MZ-executable'], 'malware.exe', {
      type: 'application/octet-stream',
    });
    fireEvent.change(within(modal2).getByLabelText('选择文件'), { target: { files: [badFile] } });
    fireEvent.submit(within(modal2).getByRole('button', { name: '开始上传' }).closest('form') as HTMLFormElement);

    const err415 = await within(modal2).findByTestId('error-unsupported-media-type');
    expect(err415).toHaveTextContent('UNSUPPORTED_MEDIA_TYPE');
    expect(err415).toHaveTextContent('req_01j8a000415');

    // 3. Oversized file (> 100 MiB) -> server returns 413 PAYLOAD_TOO_LARGE
    const hugeFile = new File(['huge-content'], 'oversized-archive.pdf', {
      type: 'application/pdf',
    });
    Object.defineProperty(hugeFile, 'size', { value: MAX_UPLOAD_SIZE_BYTES + 2048 });
    fireEvent.change(within(modal2).getByLabelText('选择文件'), { target: { files: [hugeFile] } });
    fireEvent.submit(within(modal2).getByRole('button', { name: '开始上传' }).closest('form') as HTMLFormElement);

    const err413 = await within(modal2).findByTestId('error-payload-too-large');
    expect(err413).toHaveTextContent('PAYLOAD_TOO_LARGE');
    expect(err413).toHaveTextContent('req_01j8a000413');
  });

  it('displays ResourceDetailPage tabs, appends a new file version via modal, archives/restores, and soft-deletes', async () => {
    const user = userEvent.setup();
    renderB04(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_FILE_ID}`,
      { persona: 'alice' }
    );

    expect(await screen.findByTestId(`resource-detail-${RES_FILE_ID}`)).toBeInTheDocument();
    // Switch to Versions tab
    await user.click(screen.getByTestId('resource-tab-versions'));
    expect(await screen.findByTestId('version-row-2')).toHaveTextContent('市场报告-v2.pdf');
    expect(screen.getByTestId('version-row-1')).toHaveTextContent('市场报告-v1.pdf');

    // Open Upload New Version modal and append v3
    await user.click(screen.getByTestId('open-upload-version-modal-btn'));
    const uploadModal = await screen.findByTestId('upload-version-modal');
    const v3File = new File(['%PDF-1.7 market report v3'], '市场报告-v3.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(within(uploadModal).getByLabelText('选择新版本文件'), {
      target: { files: [v3File] },
    });
    fireEvent.change(within(uploadModal).getByLabelText('版本备注（可选）'), {
      target: { value: 'rev-2026-12' },
    });
    fireEvent.submit(
      within(uploadModal).getByRole('button', { name: '确认上传' }).closest('form') as HTMLFormElement
    );

    expect(await screen.findByTestId('version-row-3')).toHaveTextContent('市场报告-v3.pdf');
    expect(screen.getByTestId('version-row-3')).toHaveTextContent('rev-2026-12');

    // Archive via Manage modal
    await user.click(screen.getByTestId('open-manage-resource-modal-btn'));
    const manageModal1 = await screen.findByTestId('manage-resource-modal');
    await user.click(within(manageModal1).getByRole('button', { name: '归档资料' }));
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('已归档资料');

    // Restore via Manage modal
    await user.click(screen.getByTestId('open-manage-resource-modal-btn'));
    const manageModal2 = await screen.findByTestId('manage-resource-modal');
    await user.click(within(manageModal2).getByRole('button', { name: '恢复资料' }));
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('已恢复资料');

    // Soft-delete via Manage modal -> shows deleted banner and hides Manage trigger
    await user.click(screen.getByTestId('open-manage-resource-modal-btn'));
    const manageModal3 = await screen.findByTestId('manage-resource-modal');
    await user.click(within(manageModal3).getByRole('button', { name: '删除资料' }));
    expect(await screen.findByTestId('resource-deleted-banner')).toHaveTextContent('不可再编辑或上传新版本');
    expect(screen.queryByTestId('open-manage-resource-modal-btn')).not.toBeInTheDocument();
  });

  it('enforces VIEWER read-only UI and surfaces 403 FORBIDDEN on unauthorized space/KB access', async () => {
    // Carol is VIEWER in SPACE_READONLY_ID (3303) / KB_READONLY_SPACE_ID (5504)
    const view1 = renderB04(
      `/spaces/${SPACE_READONLY_ID}/knowledge-bases/${KB_READONLY_SPACE_ID}`,
      { persona: 'carol' }
    );

    expect(
      await screen.findByTestId('resource-permission-readonly-notice')
    ).toHaveTextContent('只读成员');
    expect(screen.queryByTestId('open-upload-file-modal-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('open-register-source-modal-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('open-kb-settings-modal-btn')).not.toBeInTheDocument();
    view1.unmount();

    // Bob is NOT a member of SPACE_READONLY_ID (3303) -> navigating to KB 5504 renders 403 FORBIDDEN
    renderB04(`/spaces/${SPACE_READONLY_ID}/knowledge-bases/${KB_READONLY_SPACE_ID}`, {
      persona: 'bob',
    });
    const forbiddenAlert = await screen.findByTestId('error-forbidden');
    expect(forbiddenAlert).toHaveTextContent('FORBIDDEN');
    expect(forbiddenAlert).toHaveTextContent('req_01j8a000403');
  });

  it('prevents cross-space data leakage and aborts stale KB/Resource requests when switching spaces in sidebar', async () => {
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

    const spaceSelect = screen.getByLabelText('当前空间');
    await waitFor(() => expect(spaceSelect).toBeEnabled());
    await waitFor(() => expect(releaseSlowKbFetch).not.toBeNull());

    await user.selectOptions(spaceSelect, SPACE_PERSONAL_ID);

    expect(await screen.findByTestId(`space-detail-${SPACE_PERSONAL_ID}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`kb-detail-${KB_RESEARCH_ID}`)).not.toBeInTheDocument();

    await act(async () => {
      releaseSlowKbFetch?.();
    });

    expect(abortedPaths).toContain(`/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`);
    expect(screen.getByTestId(`space-detail-${SPACE_PERSONAL_ID}`)).toBeInTheDocument();
    expect(screen.getByTestId('empty-state')).toHaveTextContent('还没有知识库');
  });

  it('archives and soft-deletes resources directly from the KB resource list table', async () => {
    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, { persona: 'alice' });

    const draftRow = await screen.findByTestId(`resource-row-${RES_DRAFT_ID}`);
    expect(draftRow).toHaveTextContent('草稿笔记.md');

    await user.click(within(draftRow).getByTestId(`resource-row-menu-${RES_DRAFT_ID}`));
    await user.click(within(draftRow).getByRole('menuitem', { name: '归档' }));
    expect(await screen.findByTestId('resource-action-notice')).toHaveTextContent(
      '已归档资料「草稿笔记.md」'
    );

    // Enable includeArchived to see the archived draft and soft-delete it
    await user.click(screen.getByLabelText('包含已归档'));
    const archivedDraftRow = await screen.findByTestId(`resource-row-${RES_DRAFT_ID}`);
    await user.click(within(archivedDraftRow).getByTestId(`resource-row-menu-${RES_DRAFT_ID}`));
    await user.click(within(archivedDraftRow).getByRole('menuitem', { name: '删除' }));

    expect(await screen.findByTestId('resource-action-notice')).toHaveTextContent(
      '已删除资料「草稿笔记.md」'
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

    const user = userEvent.setup();
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, {
      persona: 'alice',
      store,
      customFetch: controlledFetch,
    });

    await screen.findByTestId(`kb-detail-${KB_RESEARCH_ID}`);
    await user.click(screen.getByTestId('open-upload-file-modal-btn'));
    const modal = await screen.findByTestId('upload-file-modal');

    const fileInput = within(modal).getByLabelText('选择文件');
    const testFile = new File(['# Markdown test'], '测试文档.md', { type: 'text/markdown' });
    fireEvent.change(fileInput, { target: { files: [testFile] } });

    const submitBtn = within(modal).getByRole('button', { name: '开始上传' });
    const form = submitBtn.closest('form') as HTMLFormElement;

    // Submit once -> enters in-flight state and shows live 上传中 indicator
    fireEvent.submit(form);
    await waitFor(() => {
      expect(within(modal).getByRole('button', { name: '上传中...' })).toBeDisabled();
    });
    expect(screen.getByTestId('kb-uploading-banner')).toHaveTextContent('上传中');

    // Attempt second submit while in-flight -> ignored
    fireEvent.submit(form);
    expect(uploadCallCount).toBe(1);

    // Reject with network failure -> surfaces 503 DEPENDENCY_UNAVAILABLE ErrorAlert
    await act(async () => {
      rejectUpload?.(new Error('对象存储连接超时（模拟网络中断）'));
    });

    const netAlert = await within(modal).findByTestId('error-response');
    expect(netAlert).toHaveTextContent('DEPENDENCY_UNAVAILABLE');
    expect(netAlert).toHaveTextContent('对象存储连接超时（模拟网络中断）');
  });

  it('shows re-import recovery actions for failed imported web pages in both KB list and detail failure banner', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });

    // Create an imported web page in the mock store first
    const createdRes = await baseFetch(
      new Request(`http://localhost/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources/web-import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.org/docs/guide', displayName: '示例公开文档' }),
      })
    );
    const created = (await createdRes.json()) as { id: string };
    const importedWebId = created.id;

    let simulateFailed = true;
    let reimportCalls = 0;

    const wrappedFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.endsWith('/resources/web-import') && req.method === 'POST') {
        reimportCalls += 1;
        simulateFailed = false;
        const orig = await baseFetch(req);
        const body = (await orig.json()) as Record<string, unknown>;
        return new Response(
          JSON.stringify({ ...body, agentSyncStatus: 'SYNC_PENDING', lastSyncError: null }),
          { status: orig.status, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const res = await baseFetch(req);
      if (simulateFailed && req.method === 'GET') {
        if (url.pathname === `/api/v1/resources/${importedWebId}`) {
          const body = (await res.json()) as Record<string, unknown>;
          return new Response(
            JSON.stringify({
              ...body,
              agentSyncStatus: 'SYNC_FAILED',
              lastSyncError: '网页正文解析失败（模拟异常）',
            }),
            { status: res.status, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`) {
          const body = (await res.json()) as { items?: Array<Record<string, unknown>> };
          if (Array.isArray(body.items)) {
            body.items = body.items.map((item) =>
              item.id === importedWebId
                ? {
                    ...item,
                    agentSyncStatus: 'SYNC_FAILED',
                    lastSyncError: '网页正文解析失败（模拟异常）',
                  }
                : item
            );
          }
          return new Response(JSON.stringify(body), {
            status: res.status,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return res;
    };

    const user = userEvent.setup();

    // 1. ResourceDetailPage failure banner exposes 更新失败，上一版仍可提问 + 重新导入 button + keeps 去提问 link
    const detailView = renderB04(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${importedWebId}`,
      { persona: 'alice', store, customFetch: wrappedFetch }
    );
    const failedBanner = await screen.findByTestId('resource-sync-failed-banner');
    expect(failedBanner).toHaveTextContent('更新失败，上一版仍可提问');
    expect(failedBanner).toHaveTextContent('网页正文解析失败（模拟异常）');
    expect(screen.getByTestId('resource-ask-link')).toBeInTheDocument();
    const bannerReimportBtn = within(failedBanner).getByTestId('resource-sync-failed-reimport-btn');
    await user.click(bannerReimportBtn);
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('正在重新建立索引');
    expect(reimportCalls).toBe(1);
    detailView.unmount();

    // 2. KnowledgeBaseDetailPage list row exposes 重新导入 button and 更新失败，上一版仍可提问 badge
    simulateFailed = true;
    renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, {
      persona: 'alice',
      store,
      customFetch: wrappedFetch,
    });
    const row = await screen.findByTestId(`resource-row-${importedWebId}`);
    expect(row).toHaveTextContent('更新失败，上一版仍可提问');
    const rowReimportBtn = within(row).getByTestId(`reimport-web-btn-${importedWebId}`);
    expect(rowReimportBtn).toHaveTextContent('重新导入');
    await user.click(rowReimportBtn);
    expect(await screen.findByTestId('resource-action-notice')).toHaveTextContent('正在重新建立索引');
    expect(reimportCalls).toBe(2);
  });

  it('converts a web bookmark in-place via 导入正文 preserving metadata and recovering cleanly from failure', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });

    // Create a bookmark (METADATA_ONLY) first
    const createdRes = await baseFetch(
      new Request(`http://localhost/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'WEB_PAGE',
          displayName: '书签原名',
          source: { url: 'https://example.org/bookmark-article' },
        }),
      })
    );
    const bookmark = (await createdRes.json()) as { id: string };
    const bookmarkId = bookmark.id;

    let failFirstImport = true;
    const wrappedFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.endsWith('/resources/web-import') && req.method === 'POST' && failFirstImport) {
        failFirstImport = false;
        return new Response(
          JSON.stringify({
            error: {
              code: 'INVALID_STATE',
              message: '目标网页暂时无法访问，请稍后重试。',
              requestId: 'req-bm-fail',
              details: [],
            },
          }),
          { status: 422, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderB04(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${bookmarkId}`,
      { persona: 'alice', store, customFetch: wrappedFetch }
    );

    // Bookmark detail shows original link and 导入正文 CTA
    const link = await screen.findByTestId('bookmark-original-url');
    expect(link).toHaveAttribute('href', 'https://example.org/bookmark-article');
    const convertBtn = screen.getByTestId('convert-bookmark-import-btn');
    expect(convertBtn).toHaveTextContent('导入正文');

    // First click fails -> original link stays intact and clickable, retry still available
    await user.click(convertBtn);
    const err = await screen.findByTestId('error-invalid-state');
    expect(err).toHaveTextContent('目标网页暂时无法访问');
    expect(screen.getByTestId('bookmark-original-url')).toHaveAttribute(
      'href',
      'https://example.org/bookmark-article'
    );

    // Second click succeeds -> converts in-place, keeps original displayName & URL, gains v1 & 可以提问
    await user.click(screen.getByTestId('convert-bookmark-import-btn'));
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('已导入网页正文');
    expect(await screen.findByTestId('resource-current-version')).toHaveTextContent('v1');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('书签原名');
    expect(screen.getByTestId('resource-ask-link')).toBeInTheDocument();
  });

  it('displays 待同步索引 for legacy SYNC_PENDING_CONTRACT files and supports one-click backfill sync without re-upload', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();

    // Seeded RES_FILE_ID in MockPlatformStore starts in SYNC_PENDING_CONTRACT
    const kbView = renderB04(`/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}`, {
      persona: 'alice',
      store,
    });
    const row = await screen.findByTestId(`resource-row-${RES_FILE_ID}`);
    expect(row).toHaveTextContent('待同步索引');
    expect(row).not.toHaveTextContent('正在建立索引');
    expect(within(row).getByTestId(`sync-file-btn-${RES_FILE_ID}`)).toHaveTextContent('立即同步');
    kbView.unmount();

    // Detail page shows legacy banner and triggers one-click backfill sync to 可以提问
    renderB04(
      `/spaces/${SPACE_TEAM_ID}/knowledge-bases/${KB_RESEARCH_ID}/resources/${RES_FILE_ID}`,
      { persona: 'alice', store }
    );
    const legacyBanner = await screen.findByTestId('resource-legacy-sync-banner');
    expect(legacyBanner).toHaveTextContent('历史文件待同步');
    await user.click(within(legacyBanner).getByTestId('resource-sync-file-btn'));
    expect(await screen.findByTestId('resource-detail-notice')).toHaveTextContent('已完成索引同步');
    expect(await screen.findByTestId('resource-ask-link')).toBeInTheDocument();
  });
});
