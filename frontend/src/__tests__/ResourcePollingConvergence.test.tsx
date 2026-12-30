import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';
import { SessionDetailPage } from '../pages/SessionDetailPage';

const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const SESSION_TEAM_ID = '88888888-8888-4888-8888-888888888801';
const KB_RESEARCH_ID = '55555555-5555-4555-8555-555555555501';
const RES_REPORT_ID = '66666666-6666-4666-8666-666666666601';

function renderSession(customFetch: typeof globalThis.fetch, store = new MockPlatformStore()) {
  return render(
    <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`]}>
      <AppProvider initialMode="mock" initialPersona="alice" mockStore={store} customFetch={customFetch}>
        <Routes>
          <Route path="/spaces/:spaceId/sessions/:sessionId" element={<SessionDetailPage />} />
        </Routes>
      </AppProvider>
    </MemoryRouter>
  );
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 16; i += 1) {
    await Promise.resolve();
  }
}

async function mountPendingSession(
  customFetch: typeof globalThis.fetch,
  store: MockPlatformStore
) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  renderSession(customFetch, store);
  for (let i = 0; i < 30; i += 1) {
    if (screen.queryByTestId(`source-resource-row-${RES_REPORT_ID}`)) {
      break;
    }
    await act(async () => {
      await flushMicrotasks();
    });
  }
  const sourcesPanel = screen.getByTestId('notebook-sources-panel');
  expect(
    within(sourcesPanel).getByTestId(`source-resource-row-${RES_REPORT_ID}`)
  ).toBeInTheDocument();
  return sourcesPanel;
}

describe('Incremental pending-resource polling convergence (F01-F04)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('F01: removes externally DELETED resource, refreshes KB counts, clears preview, and stops polling', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let pollCalls = 0;
    let kbRefreshCalls = 0;

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`) {
        const res = await baseFetch(req);
        const body = (await res.json()) as { items: Array<Record<string, unknown>> };
        for (const item of body.items) {
          if (item.id === RES_REPORT_ID) {
            item.agentSyncStatus = 'SYNC_PENDING';
            item.status = 'STORED';
          }
        }
        return Response.json(body);
      }
      if (req.method === 'GET' && url.pathname === `/api/v1/resources/${RES_REPORT_ID}`) {
        pollCalls += 1;
        const res = await baseFetch(req);
        const body = (await res.json()) as Record<string, unknown>;
        return Response.json({ ...body, status: 'DELETED', agentSyncStatus: 'SYNC_PENDING' });
      }
      if (req.method === 'GET' && url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}`) {
        kbRefreshCalls += 1;
      }
      return baseFetch(req);
    };

    const sourcesPanel = await mountPendingSession(customFetch, store);

    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });

    expect(
      within(sourcesPanel).queryByTestId(`source-resource-row-${RES_REPORT_ID}`)
    ).not.toBeInTheDocument();
    expect(pollCalls).toBe(1);
    expect(kbRefreshCalls).toBeGreaterThanOrEqual(1);

    await act(async () => {
      vi.advanceTimersByTime(15000);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(1);
  });

  it('F02: converges externally ARCHIVED resource even if agentSyncStatus remained SYNC_PENDING', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let pollCalls = 0;

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`) {
        const res = await baseFetch(req);
        const body = (await res.json()) as { items: Array<Record<string, unknown>> };
        for (const item of body.items) {
          if (item.id === RES_REPORT_ID) {
            item.agentSyncStatus = 'SYNC_PENDING';
            item.status = 'STORED';
          }
        }
        return Response.json(body);
      }
      if (req.method === 'GET' && url.pathname === `/api/v1/resources/${RES_REPORT_ID}`) {
        pollCalls += 1;
        const res = await baseFetch(req);
        const body = (await res.json()) as Record<string, unknown>;
        return Response.json({ ...body, status: 'ARCHIVED', agentSyncStatus: 'SYNC_PENDING' });
      }
      return baseFetch(req);
    };

    const sourcesPanel = await mountPendingSession(customFetch, store);

    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });

    expect(
      within(sourcesPanel).queryByTestId(`source-resource-row-${RES_REPORT_ID}`)
    ).not.toBeInTheDocument();
    expect(pollCalls).toBe(1);

    await act(async () => {
      vi.advanceTimersByTime(15000);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(1);
  });

  it('F03: stops polling immediately on 403 and revalidates space membership without looping', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let pollCalls = 0;
    let revoked = false;
    let spaceFetchCount = 0;

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === `/api/v1/spaces/${SPACE_TEAM_ID}`) {
        spaceFetchCount += 1;
        if (revoked) {
          return Response.json(
            {
              error: {
                code: 'FORBIDDEN',
                message: '已失去该空间访问权限',
                requestId: 'req_poll_403_space',
                details: [],
              },
            },
            { status: 403 }
          );
        }
      }
      if (req.method === 'GET' && url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`) {
        const res = await baseFetch(req);
        const body = (await res.json()) as { items: Array<Record<string, unknown>> };
        for (const item of body.items) {
          if (item.id === RES_REPORT_ID) {
            item.agentSyncStatus = 'SYNC_PENDING';
            item.status = 'STORED';
          }
        }
        return Response.json(body);
      }
      if (req.method === 'GET' && url.pathname === `/api/v1/resources/${RES_REPORT_ID}`) {
        pollCalls += 1;
        revoked = true;
        return Response.json(
          {
            error: {
              code: 'FORBIDDEN',
              message: '无权访问该资源',
              requestId: 'req_poll_403_res',
              details: [],
            },
          },
          { status: 403 }
        );
      }
      return baseFetch(req);
    };

    await mountPendingSession(customFetch, store);
    const spaceCallsBefore = spaceFetchCount;

    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });

    expect(screen.getByText(/已失去该空间访问权限/)).toBeInTheDocument();
    expect(spaceFetchCount).toBeGreaterThan(spaceCallsBefore);
    expect(pollCalls).toBe(1);

    await act(async () => {
      vi.advanceTimersByTime(20000);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(1);
  });

  it('F04: applies bounded backoff on 5xx, pauses with manual retry, and resumes cleanly when service recovers', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let pollCalls = 0;
    let fail5xx = true;

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`) {
        const res = await baseFetch(req);
        const body = (await res.json()) as { items: Array<Record<string, unknown>> };
        for (const item of body.items) {
          if (item.id === RES_REPORT_ID) {
            item.agentSyncStatus = 'SYNC_PENDING';
            item.status = 'STORED';
          }
        }
        return Response.json(body);
      }
      if (req.method === 'GET' && url.pathname === `/api/v1/resources/${RES_REPORT_ID}`) {
        pollCalls += 1;
        if (fail5xx) {
          return Response.json(
            {
              error: {
                code: 'INTERNAL_ERROR',
                message: '上游暂时不可用',
                requestId: `req_poll_503_${pollCalls}`,
                details: [],
              },
            },
            { status: 503 }
          );
        }
        const res = await baseFetch(req);
        const body = (await res.json()) as Record<string, unknown>;
        return Response.json({ ...body, agentSyncStatus: 'SYNCED', status: 'STORED' });
      }
      return baseFetch(req);
    };

    await mountPendingSession(customFetch, store);

    // Attempt 1 after 2500ms -> fails (backoff becomes 5000ms)
    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(1);

    // At +2500ms more (still below 5000ms backoff!) -> MUST NOT poll yet
    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(1);

    // Complete 5000ms backoff -> attempt 2 fails (backoff becomes 10000ms)
    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(2);

    // Complete 10000ms backoff -> attempt 3 fails -> PAUSES auto polling
    await act(async () => {
      vi.advanceTimersByTime(10000);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(3);

    // Advancing another 30s makes ZERO further calls while paused!
    await act(async () => {
      vi.advanceTimersByTime(30000);
      await flushMicrotasks();
    });
    expect(pollCalls).toBe(3);
    expect(screen.getByTestId('sources-poll-paused-alert')).toBeVisible();

    // Service recovers -> click manual retry button -> poll runs and converges to SYNCED
    fail5xx = false;
    fireEvent.click(screen.getByTestId('retry-resource-poll-btn'));
    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });

    expect(pollCalls).toBe(4);
    expect(screen.queryByTestId('sources-poll-paused-alert')).not.toBeInTheDocument();
  });

  it('F04b: aborts in-flight poll and discards late response when unmounting or switching context', async () => {
    const store = new MockPlatformStore();
    const baseFetch = store.createFetch({ getPersona: () => 'alice' });
    let pollAborted = false;
    let releaseLatePoll!: () => void;
    const latePollGate = new Promise<void>((resolve) => {
      releaseLatePoll = resolve;
    });
    let pollStarted = false;

    const customFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === `/api/v1/knowledge-bases/${KB_RESEARCH_ID}/resources`) {
        const res = await baseFetch(req);
        const body = (await res.json()) as { items: Array<Record<string, unknown>> };
        for (const item of body.items) {
          if (item.id === RES_REPORT_ID) {
            item.agentSyncStatus = 'SYNC_PENDING';
            item.status = 'STORED';
          }
        }
        return Response.json(body);
      }
      if (req.method === 'GET' && url.pathname === `/api/v1/resources/${RES_REPORT_ID}`) {
        pollStarted = true;
        req.signal.addEventListener('abort', () => {
          pollAborted = true;
        });
        await latePollGate;
        const res = await baseFetch(req);
        return res;
      }
      return baseFetch(req);
    };

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = renderSession(customFetch, store);
    for (let i = 0; i < 30; i += 1) {
      if (screen.queryByTestId(`source-resource-row-${RES_REPORT_ID}`)) break;
      await act(async () => {
        await flushMicrotasks();
      });
    }

    await act(async () => {
      vi.advanceTimersByTime(2500);
      await flushMicrotasks();
    });
    expect(pollStarted).toBe(true);
    expect(pollAborted).toBe(false);

    view.unmount();
    expect(pollAborted).toBe(true);

    await act(async () => {
      releaseLatePoll();
      await flushMicrotasks();
    });
  });
});
