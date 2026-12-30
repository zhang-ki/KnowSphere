import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { type MockPersonaId, MockPlatformStore } from '../api/mockServer';
import { applyTaskFrame, createTaskViewState, type TaskViewState } from '../api/taskEvents';
import { AppProvider } from '../context/AppContext';

const SPACE_PERSONAL_ID = '33333333-3333-4333-8333-333333333301';
const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const SPACE_READONLY_ID = '33333333-3333-4333-8333-333333333303';

const SESSION_TEAM_ID = '88888888-8888-4888-8888-888888888801';
const SESSION_READONLY_ID = '88888888-8888-4888-8888-888888888803';

const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';

const TASK_SUCCEEDED_ID = '99999999-9999-4999-8999-999999999902';
const TASK_FAILED_ID = '99999999-9999-4999-8999-999999999903';
const TASK_RUNNING_ID = '99999999-9999-4999-8999-999999999904';
const TASK_READONLY_ID = '99999999-9999-4999-8999-999999999905';

function renderB06(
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

describe('B06 Sessions, Tasks, SSE Timeline & Controlled ResultReferences UI', () => {
  it('lists sessions, creates a new session with Idempotency-Key, and prevents duplicate submission while in-flight', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let releaseCreate: (() => void) | null = null;
    let postSessionCount = 0;

    const controlledFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && url.pathname === '/api/v1/sessions') {
        postSessionCount += 1;
        const res = await baseFetch(req);
        await new Promise<void>((resolve) => {
          releaseCreate = resolve;
        });
        return res;
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/sessions`, { store, customFetch: controlledFetch });

    expect(await screen.findByTestId(`space-sessions-${SPACE_TEAM_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId(`session-card-${SESSION_TEAM_ID}`)).toHaveTextContent(
      'Q4 市场规模研判'
    );

    await user.type(screen.getByLabelText('会话标题'), '2026 供应链专题会话');
    const submitBtn = screen.getByRole('button', { name: '创建会话' });
    await user.click(submitBtn);

    await waitFor(() => expect(postSessionCount).toBe(1));
    expect(screen.getByRole('button', { name: '创建中...' })).toBeDisabled();

    // Attempt a second submit while in-flight -> locked
    fireEvent.submit(submitBtn.closest('form') as HTMLFormElement);
    expect(postSessionCount).toBe(1);

    await act(async () => {
      releaseCreate?.();
    });

    expect(await screen.findByText(/已创建会话「2026 供应链专题会话」/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '2026 供应链专题会话' })).toBeInTheDocument();
  });

  it('shows selected scope and toggles disabled archived KBs', async () => {
    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`);
    await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`);
    // Compact scope pill opens the KB scope panel on demand, showing active KBs pre-selected and hiding archived KBs by default
    const scopeTrigger = screen.getByTestId('kb-scope-trigger');
    expect(scopeTrigger).toHaveTextContent('市场与行业研究库');
    await user.click(scopeTrigger);
    const scopeBar = screen.getByTestId('kb-scope-selector');
    expect(scopeBar).toHaveTextContent('将搜索以下知识库');
    expect(within(scopeBar).queryByText(/2025 归档历史库/)).not.toBeInTheDocument();

    // Expanding archived toggle shows archived KB disabled, then collapses cleanly
    const toggleArchivedBtn = within(scopeBar).getByTestId('toggle-archived-kbs-btn');
    expect(toggleArchivedBtn).toHaveTextContent('已归档（1）');
    await user.click(toggleArchivedBtn);
    const archivedLabel = within(scopeBar).getByText(/2025 归档历史库/);
    const archivedCheckbox = archivedLabel.closest('label')?.querySelector('input[type="checkbox"]');
    expect(archivedCheckbox).toBeDisabled();
    await user.click(toggleArchivedBtn);
    expect(within(scopeBar).queryByText(/2025 归档历史库/)).not.toBeInTheDocument();

    const activeKbCheckbox = within(scopeBar)
      .getByText(/市场与行业研究库/)
      .closest('label')
      ?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(activeKbCheckbox).toBeChecked();
  });

  it('launches QNA/INVESTIGATION task from SessionDetailPage with inline KB scope, locks duplicate submit, and streams SSE to SUCCEEDED', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let releaseTaskPost!: () => void;
    const holdPost = new Promise<void>((resolve) => {
      releaseTaskPost = resolve;
    });
    let submitted: unknown;
    let streamRequests = 0;
    let postTaskCount = 0;

    const controlledFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && url.pathname === '/api/v1/tasks') {
        postTaskCount += 1;
        submitted = await req.clone().json();
        const res = await baseFetch(req);
        await holdPost;
        return res;
      }
      if (url.pathname.endsWith('/events')) streamRequests += 1;
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, {
      store,
      customFetch: controlledFetch,
    });

    expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();

    // Choose INVESTIGATION mode
    await user.click(screen.getByRole('button', { name: '深度调查' }));

    fireEvent.change(screen.getByLabelText('输入你的问题'), {
      target: { value: '请对比多份材料中 2026 年细分赛道增长预期' },
    });

    const launchBtn = screen.getByRole('button', { name: '发送提问' });
    await user.click(launchBtn);

    await waitFor(() => expect(postTaskCount).toBe(1));
    expect(screen.getByRole('button', { name: '正在提交...' })).toBeDisabled();
    fireEvent.submit(launchBtn.closest('form') as HTMLFormElement);
    expect(postTaskCount).toBe(1);

    await act(async () => {
      releaseTaskPost();
    });

    // Inline session stream shows the new turn and streams live SSE to completion
    expect(
      await screen.findByText('请对比多份材料中 2026 年细分赛道增长预期')
    ).toBeInTheDocument();

    await waitFor(() => expect(streamRequests).toBeGreaterThan(0));
    expect(submitted).toMatchObject({
      operation: 'INVESTIGATION',
      knowledgeBaseIds: [KB_RESEARCH_ID],
    });
    // Open full task detail for the newly created turn
    const turnEl = screen
      .getByText('请对比多份材料中 2026 年细分赛道增长预期')
      .closest('article') as HTMLElement;
    await user.click(within(turnEl).getByRole('link', { name: /完整详情/ }));

    expect(await screen.findByTestId('task-question-heading')).toHaveTextContent(
      '请对比多份材料中 2026 年细分赛道增长预期'
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('task-result-projection')).toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    // Mock label clearly visible & technical details hold SSE event timeline
    expect(screen.getByTestId('mock-result-note')).toHaveTextContent('本地演示模式');
    const techDetails = screen.getByTestId('task-technical-details');
    expect(techDetails).toHaveTextContent('FAKE_AGENT_MOCK');
    const timeline = screen.getByTestId('task-event-timeline');
    expect(timeline).toBeInTheDocument();
  });

  it('authorizes ResultReference before navigating to ResourceDetailPage and blocks unauthorized cross-space references', async () => {
    const user = userEvent.setup();
    const store = new MockPlatformStore();
    const firstRender = renderB06(`/spaces/${SPACE_TEAM_ID}/tasks/${TASK_SUCCEEDED_ID}`, {
      store,
      persona: 'alice',
    });

    const refCard = await screen.findByTestId(
      'result-reference-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'
    );
    expect(refCard).toHaveTextContent('2026 市场报告');

    // Authorized reference click -> verifies GET /api/v1/resources/{id} -> opens ResourceDetailPage
    await user.click(within(refCard).getByRole('button'));
    expect(
      await screen.findByTestId('resource-detail-66666666-6666-4666-8666-666666666601')
    ).toBeInTheDocument();
    firstRender.unmount();

    // Now simulate unauthorized reference response (403 FORBIDDEN) blocking navigation
    const store2 = new MockPlatformStore();
    const fetch403OnResource = store2.createFetch({
      getPersona: () => 'alice',
      getInjectedError: (method, pathname) => {
        if (method === 'GET' && pathname === '/api/v1/resources/66666666-6666-4666-8666-666666666601') {
          return {
            status: 403,
            body: {
              error: {
                code: 'FORBIDDEN',
                message: '无权访问该引用资源',
                requestId: 'req_ref_403',
                details: [],
              },
            },
          };
        }
        return null;
      },
    });
    renderB06(`/spaces/${SPACE_TEAM_ID}/tasks/${TASK_SUCCEEDED_ID}`, {
      store: store2,
      customFetch: fetch403OnResource,
    });

    const refCard2 = await screen.findByTestId(
      'result-reference-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'
    );
    await user.click(within(refCard2).getByRole('button'));

    const authErr = await screen.findByTestId('reference-auth-error');
    expect(authErr).toHaveTextContent('FORBIDDEN');
    expect(authErr).toHaveTextContent('req_ref_403');
    expect(
      screen.queryByTestId('resource-detail-66666666-6666-4666-8666-666666666601')
    ).not.toBeInTheDocument();
  });

  it('keeps the task title clickable across line breaks and navigable by keyboard', async () => {
    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/tasks`);
    const list = await screen.findByRole('region', { name: '提问记录列表' });
    const link = list.querySelector<HTMLAnchorElement>(`h3 a[href$="/${TASK_SUCCEEDED_ID}"]`);
    expect(link).toHaveStyle({ display: 'block' });
    link!.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByTestId(`task-detail-${TASK_SUCCEEDED_ID}`)).toBeInTheDocument();
  });

  it('blocks clicks and keyboard submission after clearing scope, then allows reselection', async () => {
    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/tasks`);
    const input = await screen.findByLabelText('输入你的问题');
    await user.type(input, '检查选库');
    const send = screen.getByRole('button', { name: '发送提问' });
    await user.click(screen.getByRole('button', { name: '清空' }));
    expect(send).toBeDisabled();
    await user.click(input);
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByText('请至少选择一个可用知识库作为搜索范围。')).toBeInTheDocument();
    expect(input).toHaveValue('检查选库');
    await user.click(screen.getByTestId(`kb-scope-chip-${KB_RESEARCH_ID}`));
    expect(send).toBeEnabled();
  });

  it('surfaces 422 INVALID_STATE on archived KB submission and enforces VIEWER 403 read-only UI', async () => {
    const user = userEvent.setup();
    const store = new MockPlatformStore();
    const firstRender = renderB06(`/spaces/${SPACE_TEAM_ID}/tasks`, { store, persona: 'alice' });

    expect(await screen.findByTestId(`space-tasks-${SPACE_TEAM_ID}`)).toBeInTheDocument();

    // KB 5501 is already checked by default; archive it server-side before submitting -> 422 INVALID_STATE
    const aliceFetch = store.createFetch({ getPersona: () => 'alice' });
    await aliceFetch(
      new Request(`http://localhost/api/v1/knowledge-bases/${KB_RESEARCH_ID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'ARCHIVED' }),
      })
    );

    await user.type(screen.getByLabelText('输入你的问题'), '尝试对刚刚归档的知识库发起任务');
    await user.click(screen.getByRole('button', { name: '发送提问' }));

    const invalidAlert = await screen.findByTestId('error-invalid-state');
    expect(invalidAlert).toHaveTextContent('INVALID_STATE');
    expect(invalidAlert).toHaveTextContent('ACTIVE');
    firstRender.unmount();

    // Carol (VIEWER in Space 3303) sees readonly notice, disabled launch form, and can still view succeeded task
    const secondRender = renderB06(`/spaces/${SPACE_READONLY_ID}/sessions/${SESSION_READONLY_ID}`, {
      persona: 'carol',
    });

    expect(await screen.findByTestId(`session-detail-${SESSION_READONLY_ID}`)).toBeInTheDocument();
    expect(screen.getByTestId('task-permission-readonly-notice')).toHaveTextContent('只读成员');
    expect(screen.getByRole('button', { name: '发送提问' })).toBeDisabled();
    expect(screen.getByTestId(`task-row-${TASK_READONLY_ID}`)).toBeInTheDocument();
    secondRender.unmount();

    // Carol on SessionsPage also sees readonly notice & disabled create session button
    renderB06(`/spaces/${SPACE_READONLY_ID}/sessions`, { persona: 'carol' });
    expect(await screen.findByTestId('session-permission-readonly-notice')).toHaveTextContent(
      '只读成员'
    );
    expect(screen.getByRole('button', { name: '创建会话' })).toBeDisabled();
  });

  it('recovers task state from server snapshot on SSE disconnect and renders FAILED task summary cleanly', async () => {
    const store = new MockPlatformStore();
    store.sseMaxFramesPerConnection = 2;
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let sseOpenCount = 0;

    const controlledFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === `/api/v1/tasks/${TASK_RUNNING_ID}/events`) {
        sseOpenCount += 1;
        if (sseOpenCount === 2) {
          store.advanceTaskToTerminal(TASK_RUNNING_ID);
        }
      }
      return baseFetch(req);
    };

    const firstRender = renderB06(`/spaces/${SPACE_TEAM_ID}/tasks/${TASK_RUNNING_ID}`, {
      store,
      customFetch: controlledFetch,
    });

    expect(await screen.findByTestId(`task-detail-${TASK_RUNNING_ID}`)).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.getByTestId('task-result-projection')).toBeInTheDocument();
      },
      { timeout: 5000 }
    );
    expect(sseOpenCount).toBeGreaterThanOrEqual(2);
    firstRender.unmount();

    // FAILED task displays error summary, retry navigation & replayed historical timeline events
    renderB06(`/spaces/${SPACE_TEAM_ID}/tasks/${TASK_FAILED_ID}`, { persona: 'alice' });
    const failedSummary = await screen.findByTestId('task-failed-summary');
    expect(failedSummary).toHaveTextContent('本次提问未能完成');
    expect(within(failedSummary).getByRole('link', { name: '修改问题重试' })).toBeInTheDocument();
    expect(screen.getByTestId('task-technical-details')).toHaveTextContent('DEPENDENCY_UNAVAILABLE');
    await waitFor(() => {
      expect(screen.getByTestId('task-progress-note')).toHaveTextContent('状态事件记录（2 条）');
    });
    const failedTimeline = screen.getByTestId('task-event-timeline');
    expect(failedTimeline).toHaveTextContent('task.snapshot');
    expect(failedTimeline).toHaveTextContent('task.failed');
    expect(failedTimeline).toHaveTextContent('evt_1003');
  });

  it('loads historical SSE event timeline when opening an already-terminal SUCCEEDED task from history (TC-21)', async () => {
    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/tasks/${TASK_SUCCEEDED_ID}`, { persona: 'alice' });

    expect(await screen.findByTestId('task-result-projection')).toBeInTheDocument();

    const techDetails = screen.getByTestId('task-technical-details');
    // Technical details remain collapsed by default; expand to inspect replayed timeline
    await user.click(within(techDetails).getByText(/技术详情/));

    await waitFor(() => {
      expect(screen.getByTestId('task-progress-note')).toHaveTextContent('状态事件记录（5 条）');
    });
    const timeline = screen.getByTestId('task-event-timeline');
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(5);
    expect(timeline).toHaveTextContent('evt_0001');
    expect(timeline).toHaveTextContent('task.snapshot');
    expect(timeline).toHaveTextContent('task.status');
    expect(timeline).toHaveTextContent('task.progress');
    expect(timeline).toHaveTextContent('task.completed');
    expect(timeline).toHaveTextContent('evt_0005');
  });

  it('aborts in-flight SSE/requests and clears cached task/result state on space switch, with accessible landmarks and keyboard focus', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    const abortedUrls: string[] = [];

    const trackingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      req.signal.addEventListener('abort', () => {
        abortedUrls.push(new URL(req.url, 'http://localhost').pathname);
      });
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/tasks/${TASK_RUNNING_ID}`, {
      store,
      customFetch: trackingFetch,
    });

    expect(await screen.findByTestId(`task-detail-${TASK_RUNNING_ID}`)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('sse-connection-status')).toHaveTextContent('实时接收进度中')
    );

    // Switch sidebar space context from 3302 -> 3301 (personal space, empty tasks)
    const spaceSelect = screen.getByLabelText('当前空间');
    await user.selectOptions(spaceSelect, SPACE_PERSONAL_ID);

    expect(await screen.findByTestId(`space-tasks-${SPACE_PERSONAL_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId('empty-state')).toHaveTextContent('还没有提问记录');
    expect(screen.queryByTestId(`task-detail-${TASK_RUNNING_ID}`)).not.toBeInTheDocument();
    expect(abortedUrls).toContain(`/api/v1/tasks/${TASK_RUNNING_ID}/events`);

    // Keyboard tab accessibility check moves cleanly from spaceSelect into main navigation links
    expect(spaceSelect).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: '概览' })).toHaveFocus();
  });

  it('renames and archives sessions, excludes archived sessions from default list and Dashboard recent sessions, and keeps archived answers/citations readable', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();

    // 1. Rename SESSION_TEAM_ID on SessionsPage and verify persistence across remount (refresh)
    const view1 = renderB06(`/spaces/${SPACE_TEAM_ID}/sessions`, { store, persona: 'alice' });
    const card = await screen.findByTestId(`session-card-${SESSION_TEAM_ID}`);
    await user.click(within(card).getByTestId(`rename-session-btn-${SESSION_TEAM_ID}`));
    const input = await screen.findByTestId(`rename-session-input-${SESSION_TEAM_ID}`);
    await user.clear(input);
    await user.type(input, 'Q4 重命名后的研判会话');
    await user.click(screen.getByTestId(`rename-session-save-${SESSION_TEAM_ID}`));
    expect(await screen.findByText(/已将会话重命名为「Q4 重命名后的研判会话」/)).toBeInTheDocument();
    view1.unmount();

    // Verify rename persisted after refresh (remount)
    const view2 = renderB06(`/spaces/${SPACE_TEAM_ID}/sessions`, { store, persona: 'alice' });
    expect(await screen.findByTestId(`session-card-${SESSION_TEAM_ID}`)).toHaveTextContent(
      'Q4 重命名后的研判会话'
    );
    view2.unmount();

    // 2. Dashboard shows renamed active session in 最近会话 with 继续对话 link
    const dashBefore = renderB06('/', { store, persona: 'alice' });
    const spaceSelectBefore = await screen.findByLabelText('当前空间');
    await user.selectOptions(spaceSelectBefore, SPACE_TEAM_ID);
    const recentBefore = await screen.findByTestId('dashboard-recent-sessions');
    expect(
      await within(recentBefore).findByTestId(`recent-session-card-${SESSION_TEAM_ID}`)
    ).toHaveTextContent('Q4 重命名后的研判会话');
    expect(
      within(recentBefore).getByTestId(`recent-session-continue-${SESSION_TEAM_ID}`)
    ).toHaveTextContent('继续对话');
    dashBefore.unmount();

    // 3. Archive session -> immediately disappears from default ACTIVE SessionsPage list
    const view3 = renderB06(`/spaces/${SPACE_TEAM_ID}/sessions`, { store, persona: 'alice' });
    const cardBeforeArchive = await screen.findByTestId(`session-card-${SESSION_TEAM_ID}`);
    await user.click(within(cardBeforeArchive).getByTestId(`archive-session-btn-${SESSION_TEAM_ID}`));
    expect(await screen.findByText(/已归档会话「Q4 重命名后的研判会话」/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId(`session-card-${SESSION_TEAM_ID}`)).not.toBeInTheDocument();
    });
    view3.unmount();

    // 4. Dashboard recent sessions excludes the archived session
    const dashAfter = renderB06('/', { store, persona: 'alice' });
    const spaceSelectAfter = await screen.findByLabelText('当前空间');
    await user.selectOptions(spaceSelectAfter, SPACE_TEAM_ID);
    const recentAfter = await screen.findByTestId('dashboard-recent-sessions');
    await waitFor(() => {
      expect(within(recentAfter).queryByTestId(`recent-session-card-${SESSION_TEAM_ID}`)).not.toBeInTheDocument();
    });
    dashAfter.unmount();

    // 5. Switch to 已归档 filter on SessionsPage -> open archived session -> old answer & citation remain viewable
    renderB06(`/spaces/${SPACE_TEAM_ID}/sessions`, { store, persona: 'alice' });
    const filter = await screen.findByLabelText('按会话状态筛选');
    await user.selectOptions(filter, 'ARCHIVED');
    const archivedCard = await screen.findByTestId(`session-card-${SESSION_TEAM_ID}`);
    expect(archivedCard).toHaveTextContent('Q4 重命名后的研判会话');
    await user.click(within(archivedCard).getByRole('link', { name: '查看记录' }));

    expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId('session-archived-banner')).toHaveTextContent('当前会话已归档');
    expect(await screen.findByTestId(`chat-answer-${TASK_SUCCEEDED_ID}`)).toBeInTheDocument();
    const refsSection = await screen.findByTestId(`chat-references-${TASK_SUCCEEDED_ID}`);
    const refButtons = within(refsSection).getAllByRole('button');
    expect(refButtons.length).toBeGreaterThan(0);
    await user.click(refButtons[0]!);
    expect(await screen.findByTestId(/^resource-detail-/)).toBeInTheDocument();
  });

  it('resets stale out-of-range client cursor on authoritative task.snapshot without mutating terminal tasks (S04/S06)', async () => {
    const store = new MockPlatformStore();
    const aliceFetch = store.createFetch({ getPersona: () => 'alice' });

    // Negative afterSeq returns 400 INVALID_ARGUMENT per OpenAPI contract
    const negRes = await aliceFetch(
      new Request(`http://localhost/api/v1/tasks/${TASK_RUNNING_ID}/events?afterSeq=-1`)
    );
    expect(negRes.status).toBe(400);

    // Out-of-range afterSeq=9999 falls back to authoritative task.snapshot with valid cursor <= head
    const oobRes = await aliceFetch(
      new Request(`http://localhost/api/v1/tasks/${TASK_RUNNING_ID}/events?afterSeq=9999`)
    );
    expect(oobRes.status).toBe(200);
    const reader = oobRes.body!.getReader();
    const firstChunk = new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    expect(firstChunk).toContain('event: task.snapshot');
    expect(firstChunk).not.toContain('evt_9999');

    // Client-side applyTaskFrame resets out-of-range cursor 9999 down to snapshot head 3 and accepts seq 4
    const baseTask = await (
      await aliceFetch(new Request(`http://localhost/api/v1/tasks/${TASK_RUNNING_ID}`))
    ).json();
    let state: TaskViewState = {
      ...createTaskViewState(baseTask),
      status: 'RUNNING',
      lastEventSeq: 9999,
      lastEventId: 'evt_9999',
    };
    state = applyTaskFrame(state, {
      id: 'evt_0001',
      event: 'task.snapshot',
      data: {
        taskId: TASK_RUNNING_ID,
        status: 'RUNNING',
        executionMode: 'FAKE_AGENT_MOCK',
        latestEventId: 'evt_0003',
        result: null,
        error: null,
        occurredAt: '2026-12-28T00:00:00Z',
      },
    } as never);
    expect(state.lastEventSeq).toBe(3);
    expect(state.lastEventId).toBe('evt_0003');

    state = applyTaskFrame(state, {
      id: 'evt_0004',
      event: 'task.completed',
      data: {
        taskId: TASK_RUNNING_ID,
        status: 'SUCCEEDED',
        result: {
          id: 'res-1',
          resultType: 'ANSWER_SUMMARY',
          title: 'Done',
          summary: 'Recovered after reset',
          statusDetail: 'ANSWERED',
          unansweredItems: [],
          references: [],
          storageRef: 'mem://1',
          createdAt: '2026-12-28T00:00:01Z',
        },
        occurredAt: '2026-12-28T00:00:01Z',
      },
    } as never);
    expect(state.status).toBe('SUCCEEDED');
    expect(state.lastEventSeq).toBe(4);

    // Terminal state remains immutable even if an older or conflicting snapshot arrives later
    const afterStaleSnapshot = applyTaskFrame(state, {
      id: 'evt_0001',
      event: 'task.snapshot',
      data: {
        taskId: TASK_RUNNING_ID,
        status: 'RUNNING',
        executionMode: 'FAKE_AGENT_MOCK',
        latestEventId: 'evt_0002',
        result: null,
        error: null,
        occurredAt: '2026-12-28T00:00:02Z',
      },
    } as never);
    expect(afterStaleSnapshot).toBe(state);
  });
});
