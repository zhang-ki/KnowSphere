import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { type MockPersonaId, MockPlatformStore } from '../api/mockServer';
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

  it('launches QNA/INVESTIGATION task from SessionDetailPage, locks duplicate submit, streams SSE to SUCCEEDED with explicit mock labels & no cancel/percent', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let releaseTaskPost: (() => void) | null = null;
    let postTaskCount = 0;

    const controlledFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && url.pathname === '/api/v1/tasks') {
        postTaskCount += 1;
        const res = await baseFetch(req);
        await new Promise<void>((resolve) => {
          releaseTaskPost = resolve;
        });
        return res;
      }
      return baseFetch(req);
    };

    const user = userEvent.setup();
    renderB06(`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`, {
      store,
      customFetch: controlledFetch,
    });

    expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();

    // Archived KB 5503 is disabled and clearly labeled
    const archivedLabel = screen.getByText(/2025 归档历史库/);
    const archivedCheckbox = archivedLabel.closest('label')?.querySelector('input[type="checkbox"]');
    expect(archivedCheckbox).toBeDisabled();

    // Select active KB 5501 and choose INVESTIGATION
    await user.selectOptions(screen.getByLabelText('任务类型 (operation)'), 'INVESTIGATION');
    const activeKbCheckbox = screen
      .getByText(/市场与行业研究库/)
      .closest('label')
      ?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await user.click(activeKbCheckbox);

    await user.type(
      screen.getByLabelText('问题 / 调查目标 (input.question)'),
      '请对比多份材料中 2026 年细分赛道增长预期'
    );
    await user.type(
      screen.getByLabelText('聚焦提示 / 补充说明（focusHints，可选，逗号或换行分隔）'),
      '市场规模, 同比增速'
    );

    const launchBtn = screen.getByRole('button', { name: '提交任务（202 排队）' });
    await user.click(launchBtn);

    await waitFor(() => expect(postTaskCount).toBe(1));
    expect(screen.getByRole('button', { name: '提交中...' })).toBeDisabled();
    fireEvent.submit(launchBtn.closest('form') as HTMLFormElement);
    expect(postTaskCount).toBe(1);

    await act(async () => {
      releaseTaskPost?.();
    });

    // Server confirms 202 QUEUED without synchronous answer
    const banner = await screen.findByTestId('task-created-banner');
    expect(banner).toHaveTextContent('QUEUED');
    expect(banner).toHaveTextContent('FAKE_AGENT_MOCK');

    // Navigate into TaskDetailPage -> SSE streams QUEUED -> DISPATCHED -> RUNNING -> progress -> SUCCEEDED
    await user.click(
      within(banner).getByRole('link', { name: '进入任务详情并订阅实时 SSE 事件流' })
    );

    expect(await screen.findByTestId('task-execution-boundary')).toHaveTextContent(
      'FAKE_AGENT_MOCK'
    );
    expect(screen.getByTestId('task-execution-boundary')).toHaveTextContent('NONE/TBD');
    expect(screen.getByTestId('task-execution-boundary')).toHaveTextContent('isMockResult: true');

    await waitFor(() => {
      expect(screen.getByTestId('task-confirmed-status')).toHaveTextContent('SUCCEEDED');
    });

    const timeline = screen.getByTestId('task-event-timeline');
    expect(timeline).toHaveTextContent('task.snapshot');
    expect(timeline).toHaveTextContent('task.status');
    expect(timeline).toHaveTextContent('task.progress');
    expect(timeline).toHaveTextContent('task.completed');

    const resultSection = screen.getByTestId('task-result-projection');
    expect(resultSection).toHaveTextContent('MOCK_PLACEHOLDER');
    expect(resultSection).toHaveTextContent('MOCK_RESULT');
    expect(resultSection).toHaveTextContent('isMockResult: true');

    // Non-goals enforced: NO remote cancel button and NO fabricated progress percentage
    expect(screen.queryByRole('button', { name: /取消/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('task-progress-note')).toHaveTextContent('percent 保持 null');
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
    expect(refCard).toHaveTextContent('2026 市场报告（第 2 版）');
    expect(refCard).toHaveTextContent('受平台空间权限保护');

    // Authorized reference click -> verifies GET /api/v1/resources/{id} -> opens ResourceDetailPage
    await user.click(within(refCard).getByRole('button', { name: '授权校验并查看关联资源' }));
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
    await user.click(within(refCard2).getByRole('button', { name: '授权校验并查看关联资源' }));

    const authErr = await screen.findByTestId('reference-auth-error');
    expect(authErr).toHaveTextContent('FORBIDDEN');
    expect(authErr).toHaveTextContent('req_ref_403');
    expect(
      screen.queryByTestId('resource-detail-66666666-6666-4666-8666-666666666601')
    ).not.toBeInTheDocument();
  });

  it('surfaces 422 INVALID_STATE on archived KB submission and enforces VIEWER 403 read-only UI', async () => {
    const user = userEvent.setup();
    const store = new MockPlatformStore();
    const firstRender = renderB06(`/spaces/${SPACE_TEAM_ID}/tasks`, { store, persona: 'alice' });

    expect(await screen.findByTestId(`space-tasks-${SPACE_TEAM_ID}`)).toBeInTheDocument();

    // Select KB 5501 while it is ACTIVE, then archive it server-side before submitting -> 422 INVALID_STATE
    const kbCheckbox = screen
      .getByText(/市场与行业研究库/)
      .closest('label')
      ?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await user.click(kbCheckbox);

    // Archive KB 5501 behind the scenes to simulate stale UI selection race
    const aliceFetch = store.createFetch({ getPersona: () => 'alice' });
    await aliceFetch(
      new Request(`http://localhost/api/v1/knowledge-bases/${KB_RESEARCH_ID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'ARCHIVED' }),
      })
    );

    await user.type(
      screen.getByLabelText('问题 / 调查目标 (input.question)'),
      '尝试对刚刚归档的知识库发起任务'
    );
    await user.click(screen.getByRole('button', { name: '提交任务（202 排队）' }));

    const invalidAlert = await screen.findByTestId('error-invalid-state');
    expect(invalidAlert).toHaveTextContent('INVALID_STATE');
    expect(invalidAlert).toHaveTextContent('ACTIVE');
    firstRender.unmount();

    // Carol (VIEWER in Space 3303) sees readonly notice, disabled launch form, and can still view succeeded task
    const secondRender = renderB06(`/spaces/${SPACE_READONLY_ID}/sessions/${SESSION_READONLY_ID}`, {
      persona: 'carol',
    });

    expect(await screen.findByTestId(`session-detail-${SESSION_READONLY_ID}`)).toBeInTheDocument();
    expect(screen.getByTestId('task-permission-readonly-notice')).toHaveTextContent('VIEWER');
    expect(screen.getByRole('button', { name: '提交任务（202 排队）' })).toBeDisabled();
    expect(screen.getByTestId(`task-card-${TASK_READONLY_ID}`)).toBeInTheDocument();
    secondRender.unmount();

    // Carol on SessionsPage also sees readonly notice & disabled create session button
    renderB06(`/spaces/${SPACE_READONLY_ID}/sessions`, { persona: 'carol' });
    expect(await screen.findByTestId('session-permission-readonly-notice')).toHaveTextContent(
      'VIEWER'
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
        expect(screen.getByTestId('task-confirmed-status')).toHaveTextContent('SUCCEEDED');
      },
      { timeout: 5000 }
    );
    expect(sseOpenCount).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('task-result-projection')).toBeInTheDocument();
    firstRender.unmount();

    // FAILED task displays error summary & retry navigation
    renderB06(`/spaces/${SPACE_TEAM_ID}/tasks/${TASK_FAILED_ID}`, { persona: 'alice' });
    const failedSummary = await screen.findByTestId('task-failed-summary');
    expect(failedSummary).toHaveTextContent('DEPENDENCY_UNAVAILABLE');
    expect(failedSummary).toHaveTextContent('可重试：是');
    expect(within(failedSummary).getByRole('link', { name: '前往重新发起任务' })).toBeInTheDocument();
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
      expect(screen.getByTestId('sse-connection-status')).toHaveTextContent('SSE 实时事件流已连接')
    );

    // Switch top-bar space context from 3302 -> 3301 (personal space, empty tasks)
    const spaceSelect = screen.getByLabelText('当前空间上下文');
    await user.selectOptions(spaceSelect, SPACE_PERSONAL_ID);

    expect(await screen.findByTestId(`space-tasks-${SPACE_PERSONAL_ID}`)).toBeInTheDocument();
    expect(await screen.findByTestId('empty-state')).toHaveTextContent('当前空间暂无任务');
    expect(screen.queryByTestId(`task-detail-${TASK_RUNNING_ID}`)).not.toBeInTheDocument();
    expect(abortedUrls).toContain(`/api/v1/tasks/${TASK_RUNNING_ID}/events`);

    // Keyboard tab accessibility check moves cleanly from spaceSelect into main navigation links
    expect(spaceSelect).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: '概览' })).toHaveFocus();
  });
});
