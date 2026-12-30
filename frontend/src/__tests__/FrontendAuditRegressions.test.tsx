import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveKbScope } from '../utils/kbScope';
import { loadPagedOptions } from '../utils/pagedOptions';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import type { KnowledgeBase, Session } from '../api/types';
import { ActionMenu, type ActionMenuItem } from '../components/ActionMenu';
import { AppProvider } from '../context/AppContext';

const SPACE_PERSONAL_ID = '33333333-3333-4333-8333-333333333301';
const SPACE_TEAM_ID = '33333333-3333-4333-8333-333333333302';
const SESSION_TEAM_ID = '88888888-8888-4888-8888-888888888801';
const KB_ARCHIVED_ID = '55555555-5555-4555-8555-555555555503';
const USER_ALICE_ID = '11111111-1111-4111-8111-111111111101';

function makeKb(
  index: number,
  overrides: Partial<KnowledgeBase> = {}
): KnowledgeBase {
  const suffix = String(index).padStart(4, '0');
  return {
    id: `55555555-5555-4555-8555-55555555${suffix}`,
    spaceId: SPACE_TEAM_ID,
    name: `知识库-${index}`,
    description: null,
    status: 'ACTIVE',
    resourceCount: 1,
    searchableResourceCount: 1,
    indexingResourceCount: 0,
    failedResourceCount: 0,
    bookmarkResourceCount: 0,
    archivedResourceCount: 0,
    createdBy: USER_ALICE_ID,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function LocationProbe(): React.ReactElement {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>
      <button type="button" data-testid="nav-back-btn" onClick={() => navigate(-1)}>
        back
      </button>
      <button type="button" data-testid="nav-forward-btn" onClick={() => navigate(1)}>
        forward
      </button>
    </div>
  );
}

describe('Frontend Audit Regressions (P1/P2 findings + TC-37/TC-38/TC-40)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  describe('P1 · TC-23 Explicit KB scope & pagination across >100 KBs', () => {
    function createManyKbFetch(
      store: MockPlatformStore,
      kbs: KnowledgeBase[],
      options?: {
        onCreateTask?: (body: Record<string, unknown>) => void;
        forbiddenKbIds?: Set<string>;
        detailStatusOverrides?: Map<string, number>;
        detailPayloadOverrides?: Map<string, KnowledgeBase>;
      }
    ): typeof globalThis.fetch {
      const baseFetch = store.createFetch({ getPersona: () => 'alice' });
      const kbMap = new Map(kbs.map((kb) => [kb.id, kb]));

      return async (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url, 'http://localhost');

        if (
          req.method === 'GET' &&
          url.pathname === `/api/v1/spaces/${SPACE_TEAM_ID}/knowledge-bases`
        ) {
          const status = url.searchParams.get('status');
          const page = Number(url.searchParams.get('page') ?? '1');
          const pageSize = Math.min(Number(url.searchParams.get('pageSize') ?? '20'), 100);
          const filtered = status ? kbs.filter((kb) => kb.status === status) : kbs;
          const start = (page - 1) * pageSize;
          const items = filtered.slice(start, start + pageSize);
          return new Response(
            JSON.stringify({ items, page, pageSize, total: filtered.length }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const singleKbMatch = url.pathname.match(/^\/api\/v1\/knowledge-bases\/([^/]+)$/);
        if (req.method === 'GET' && singleKbMatch) {
          const kbId = decodeURIComponent(singleKbMatch[1]!);
          const overrideStatus = options?.detailStatusOverrides?.get(kbId);
          if (overrideStatus && overrideStatus >= 400) {
            return new Response(
              JSON.stringify({
                code:
                  overrideStatus === 403
                    ? 'FORBIDDEN'
                    : overrideStatus === 404
                      ? 'NOT_FOUND'
                      : 'INTERNAL_ERROR',
                message: `模拟详情校验返回 ${overrideStatus}`,
                requestId: `req-kb-${overrideStatus}`,
                details: [],
              }),
              { status: overrideStatus, headers: { 'Content-Type': 'application/json' } }
            );
          }
          const overridePayload = options?.detailPayloadOverrides?.get(kbId);
          if (overridePayload) {
            return new Response(JSON.stringify(overridePayload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (options?.forbiddenKbIds?.has(kbId)) {
            return new Response(
              JSON.stringify({
                code: 'FORBIDDEN',
                message: '无权访问该知识库',
                requestId: 'req-kb-403',
                details: [],
              }),
              { status: 403, headers: { 'Content-Type': 'application/json' } }
            );
          }
          const found = kbMap.get(kbId);
          if (found) {
            return new Response(JSON.stringify(found), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(
            JSON.stringify({
              code: 'NOT_FOUND',
              message: '知识库不存在',
              requestId: 'req-kb-404',
              details: [],
            }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (req.method === 'POST' && url.pathname === '/api/v1/tasks') {
          const body = (await req.clone().json()) as Record<string, unknown>;
          options?.onCreateTask?.(body);
          return new Response(
            JSON.stringify({
              id: '99999999-9999-4999-8999-999999990101',
              spaceId: body.spaceId,
              sessionId: body.sessionId ?? null,
              submittedBy: USER_ALICE_ID,
              operation: body.operation,
              knowledgeBaseIds: body.knowledgeBaseIds,
              input: body.input,
              status: 'SUCCEEDED',
              executionMode: 'KNOWLEDGEWEAVER',
              correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccc0101',
              links: {
                self: '/api/v1/tasks/99999999-9999-4999-8999-999999990101',
                events: '/api/v1/tasks/99999999-9999-4999-8999-999999990101/events',
              },
              result: {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0101',
                resultType: 'ANSWER_SUMMARY',
                title: null,
                summary: '已精准检索目标知识库。',
                statusDetail: 'ANSWERED',
                unansweredItems: [],
                references: [],
                storageRef: null,
                createdAt: '2026-12-14T10:00:00Z',
                toolTraces: [],
              },
              error: null,
              createdAt: '2026-12-14T10:00:00Z',
              updatedAt: '2026-12-14T10:00:00Z',
              finishedAt: '2026-12-14T10:00:00Z',
            }),
            { status: 202, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return baseFetch(req);
      };
    }

    it('keeps 101 libraries lazy, searches page two of an unopened library and tracks indexing', async () => {
      const store = new MockPlatformStore();
      const kbs = Array.from({ length: 101 }, (_, i) =>
        makeKb(i + 1, { resourceCount: i === 100 ? 51 : 0 })
      );
      const last = kbs[100]!;
      const base = createManyKbFetch(store, kbs);
      const pages: number[] = [];
      let refreshes = 0;
      const customFetch: typeof fetch = async (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);
        if (url.pathname === '/api/v1/resources/res-2-0') {
          refreshes++;
          return Response.json({
            id: 'res-2-0', knowledgeBaseId: last.id, type: 'FILE', status: 'STORED',
            displayName: 'Hidden document refreshed', agentSyncStatus: 'SYNCED',
          });
        }
        if (url.pathname !== `/api/v1/knowledge-bases/${last.id}/resources`) return base(req);
        const page = Number(url.searchParams.get('page'));
        pages.push(page);
        const items = Array.from({ length: page === 1 ? 50 : 1 }, (_, i) => ({
          id: `res-${page}-${i}`, knowledgeBaseId: last.id, type: 'FILE', status: 'STORED',
          displayName: page === 1 ? `First ${i}` : 'Hidden document',
          agentSyncStatus: page === 2 && pages.length === 2 ? 'SYNC_PENDING' : 'SYNCED',
        }));
        return Response.json({ items, total: 51, page, pageSize: 50 });
      };
      const user = userEvent.setup();
      render(
        <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`]}>
          <AppProvider initialMode="mock" mockStore={store} customFetch={customFetch}>
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );
      const panel = within(await screen.findByTestId('notebook-sources-panel'));
      expect(panel.getAllByTestId(/^source-kb-item-/)).toHaveLength(30);
      await user.click(panel.getByText(/展开其余 71/));
      expect(panel.getAllByTestId(/^source-kb-item-/)).toHaveLength(101);
      expect(pages).toEqual([]);
      await user.type(panel.getByLabelText('筛选来源'), 'Hidden');
      expect(await panel.findByText('Hidden document')).toBeVisible();
      expect(pages).toEqual([1, 2]);
      expect(await panel.findByText('Hidden document refreshed', {}, { timeout: 5000 })).toBeVisible();
      expect(refreshes).toBe(1);
      expect(pages).toEqual([1, 2]);
      expect(panel.getAllByTestId(/^source-kb-item-/)).toHaveLength(1);
    }, 12000);

    it('loads page 2+ KBs and submits ONLY the 101st KB when entering session with ?kbId=kb101', async () => {
      const store = new MockPlatformStore();
      const kbs = Array.from({ length: 101 }, (_, i) => makeKb(i + 1));
      const kb1 = kbs[0]!;
      const kb101 = kbs[100]!;
      const submittedBodies: Array<Record<string, unknown>> = [];

      // Seed stale session memory pointing to kb1 to prove explicit ?kbId overrides it
      window.localStorage.setItem(
        `ks:session-kb-scope:alice:${SPACE_TEAM_ID}:${SESSION_TEAM_ID}`,
        JSON.stringify([kb1.id])
      );

      const user = userEvent.setup();
      render(
        <MemoryRouter
          initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kb101.id}`]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, kbs, {
              onCreateTask: (b) => submittedBodies.push(b),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId('kb-scope-trigger')).toHaveTextContent('知识库-101');
      expect(screen.getByTestId('kb-scope-trigger')).not.toHaveTextContent('等 20 个库');

      await user.type(screen.getByLabelText('输入你的问题'), '核对第 101 个库的条款');
      await user.click(screen.getByRole('button', { name: '发送提问' }));

      await waitFor(() => expect(submittedBodies).toHaveLength(1));
      expect(submittedBodies[0]?.knowledgeBaseIds).toEqual([kb101.id]);
    });

    it('overrides stale session memory at the 100-KB boundary when ?kbId=kb100 is explicit', async () => {
      const store = new MockPlatformStore();
      const kbs = Array.from({ length: 100 }, (_, i) => makeKb(i + 1));
      const kb1 = kbs[0]!;
      const kb100 = kbs[99]!;
      const submittedBodies: Array<Record<string, unknown>> = [];

      window.localStorage.setItem(
        `ks:session-kb-scope:alice:${SPACE_TEAM_ID}:${SESSION_TEAM_ID}`,
        JSON.stringify([kb1.id])
      );

      const user = userEvent.setup();
      render(
        <MemoryRouter
          initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kb100.id}`]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, kbs, {
              onCreateTask: (b) => submittedBodies.push(b),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId('kb-scope-trigger')).toHaveTextContent('知识库-100');

      await user.type(screen.getByLabelText('输入你的问题'), '核对第 100 个库');
      await user.click(screen.getByRole('button', { name: '发送提问' }));

      await waitFor(() => expect(submittedBodies).toHaveLength(1));
      expect(submittedBodies[0]?.knowledgeBaseIds).toEqual([kb100.id]);
    });

    it('blocks submission and refuses to fall back to saved memory when explicit ?kbId is ARCHIVED', async () => {
      const store = new MockPlatformStore();
      const kbActive = makeKb(1);
      const kbArchived = makeKb(2, {
        id: KB_ARCHIVED_ID,
        name: '2025 归档历史库',
        status: 'ARCHIVED',
      });
      const submittedBodies: Array<Record<string, unknown>> = [];

      window.localStorage.setItem(
        `ks:session-kb-scope:alice:${SPACE_TEAM_ID}:${SESSION_TEAM_ID}`,
        JSON.stringify([kbActive.id])
      );

      const user = userEvent.setup();
      render(
        <MemoryRouter
          initialEntries={[
            `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kbArchived.id}`,
          ]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, [kbActive, kbArchived], {
              onCreateTask: (b) => submittedBodies.push(b),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      const alert = await screen.findByTestId('kb-explicit-scope-error');
      expect(alert).toHaveTextContent('2025 归档历史库');
      expect(alert).toHaveTextContent('已归档');
      expect(screen.getByTestId('kb-scope-selector')).toBeInTheDocument();

      // Attempting to submit without manually reselecting must be blocked
      await user.type(screen.getByLabelText('输入你的问题'), '不应回退到其他库');
      expect(screen.getByRole('button', { name: '发送提问' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      expect(submittedBodies).toHaveLength(0);

      // Once user explicitly chooses kbActive, submission proceeds with ONLY kbActive
      await user.click(within(screen.getByTestId(`kb-scope-chip-${kbActive.id}`)).getByRole('checkbox'));
      expect(screen.queryByTestId('kb-explicit-scope-error')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '发送提问' })).toBeEnabled();
      await user.click(screen.getByRole('button', { name: '发送提问' }));

      await waitFor(() => expect(submittedBodies).toHaveLength(1));
      expect(submittedBodies[0]?.knowledgeBaseIds).toEqual([kbActive.id]);
    });

    it('blocks submission without falling back when explicit ?kbId is invalid (404) or forbidden (403)', async () => {
      const store = new MockPlatformStore();
      const kbActive = makeKb(1);
      const submittedBodies: Array<Record<string, unknown>> = [];
      const forbiddenId = '55555555-5555-4555-8555-555555559403';

      window.localStorage.setItem(
        `ks:session-kb-scope:alice:${SPACE_TEAM_ID}:${SESSION_TEAM_ID}`,
        JSON.stringify([kbActive.id])
      );

      const user = userEvent.setup();
      // Case 1: invalid 404 kbId
      const view404 = render(
        <MemoryRouter
          initialEntries={[
            `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=55555555-5555-4555-8555-555555559404`,
          ]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, [kbActive], {
              onCreateTask: (b) => submittedBodies.push(b),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('kb-explicit-scope-error')).toHaveTextContent('不存在或不可访问');
      await user.type(screen.getByLabelText('输入你的问题'), '无效链接不应提交');
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      expect(submittedBodies).toHaveLength(0);
      view404.unmount();

      // Case 2: forbidden 403 kbId
      render(
        <MemoryRouter
          initialEntries={[
            `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${forbiddenId}`,
          ]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, [kbActive], {
              onCreateTask: (b) => submittedBodies.push(b),
              forbiddenKbIds: new Set([forbiddenId]),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('kb-explicit-scope-error')).toHaveTextContent('无权访问');
      await user.type(screen.getByLabelText('输入你的问题'), '无权链接不应提交');
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      expect(submittedBodies).toHaveLength(0);
    });

    it('fails closed when KB detail returns 404 or 500 even if listKnowledgeBases still includes that KB', async () => {
      const store = new MockPlatformStore();
      const kb1 = makeKb(1);
      const kb2 = makeKb(2);
      const submittedBodies: Array<Record<string, unknown>> = [];
      const user = userEvent.setup();

      // Case 1: Detail 404 while list still contains kb1 -> MUST block submission (no list fallback)
      const view404 = render(
        <MemoryRouter
          initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kb1.id}`]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, [kb1, kb2], {
              onCreateTask: (b) => submittedBodies.push(b),
              detailStatusOverrides: new Map([[kb1.id, 404]]),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('kb-explicit-scope-error')).toHaveTextContent('不存在或不可访问');
      await user.type(screen.getByLabelText('输入你的问题'), '详情 404 不应回退列表');
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      expect(submittedBodies).toHaveLength(0);
      view404.unmount();

      // Case 2: Detail 500 while list still contains kb1 -> MUST block submission (no list fallback)
      render(
        <MemoryRouter
          initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kb1.id}`]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, [kb1, kb2], {
              onCreateTask: (b) => submittedBodies.push(b),
              detailStatusOverrides: new Map([[kb1.id, 500]]),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('kb-explicit-scope-error')).toHaveTextContent('详情校验失败');
      await user.type(screen.getByLabelText('输入你的问题'), '详情 500 不应回退列表');
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      expect(submittedBodies).toHaveLength(0);
    });

    it('fails closed when KB detail returns a mismatched knowledge base ID', async () => {
      const store = new MockPlatformStore();
      const kb1 = makeKb(1);
      const kb2 = makeKb(2);
      const submittedBodies: Array<Record<string, unknown>> = [];
      const user = userEvent.setup();

      render(
        <MemoryRouter
          initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kb1.id}`]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, [kb1, kb2], {
              onCreateTask: (b) => submittedBodies.push(b),
              detailPayloadOverrides: new Map([[kb1.id, kb2]]),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('kb-explicit-scope-error')).toHaveTextContent(
        '返回标识不一致'
      );
      await user.type(screen.getByLabelText('输入你的问题'), '返回错误 ID 不应允许提交');
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      expect(submittedBodies).toHaveLength(0);
    });

    it('blocks submission without widening scope to 20 KBs when ?kbId= or ?kbId=%20 is blank', async () => {
      const store = new MockPlatformStore();
      const kbs = Array.from({ length: 22 }, (_, i) => makeKb(i + 1));
      const submittedBodies: Array<Record<string, unknown>> = [];
      const user = userEvent.setup();

      for (const rawQuery of ['?kbId=', '?kbId=%20']) {
        window.localStorage.clear();
        const view = render(
          <MemoryRouter
            initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}${rawQuery}`]}
          >
            <AppProvider
              initialMode="mock"
              mockStore={store}
              customFetch={createManyKbFetch(store, kbs, {
                onCreateTask: (b) => submittedBodies.push(b),
              })}
            >
              <AppRoutes />
            </AppProvider>
          </MemoryRouter>
        );

        expect(await screen.findByTestId('kb-explicit-scope-error')).toHaveTextContent(
          '参数（kbId）为空或格式无效'
        );
        expect(screen.getByTestId('kb-scope-trigger')).toHaveTextContent('选择知识库');
        expect(screen.getByTestId('kb-scope-trigger')).not.toHaveTextContent('等 20 个库');

        await user.type(screen.getByLabelText('输入你的问题'), `空白参数测试 ${rawQuery}`);
        await user.click(screen.getByRole('button', { name: '发送提问' }));
        expect(submittedBodies).toHaveLength(0);
        view.unmount();
      }
    });

    it('supports repeated ?kbId=a&kbId=b parameters and fails closed if any repeated kbId is invalid', async () => {
      const store = new MockPlatformStore();
      const kbs = Array.from({ length: 25 }, (_, i) => makeKb(i + 1));
      const kb1 = kbs[0]!;
      const kb25 = kbs[24]!;
      const submittedBodies: Array<Record<string, unknown>> = [];
      const user = userEvent.setup();

      // Case 1: Two valid repeated kbId params -> selects & submits BOTH
      const viewValid = render(
        <MemoryRouter
          initialEntries={[
            `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kb1.id}&kbId=${kb25.id}`,
          ]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, kbs, {
              onCreateTask: (b) => submittedBodies.push(b),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId('kb-scope-trigger')).toHaveTextContent('知识库-1 等 2 个库');

      await user.type(screen.getByLabelText('输入你的问题'), '核对双显式知识库');
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      await waitFor(() => expect(submittedBodies).toHaveLength(1));
      expect(submittedBodies[0]?.knowledgeBaseIds).toEqual([kb1.id, kb25.id]);
      viewValid.unmount();

      // Case 2: One valid + one invalid repeated kbId -> fails closed, does NOT silently submit only kb1
      render(
        <MemoryRouter
          initialEntries={[
            `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?kbId=${kb1.id}&kbId=55555555-5555-4555-8555-555555559999`,
          ]}
        >
          <AppProvider
            initialMode="mock"
            mockStore={store}
            customFetch={createManyKbFetch(store, kbs, {
              onCreateTask: (b) => submittedBodies.push(b),
            })}
          >
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('kb-explicit-scope-error')).toHaveTextContent('不存在或不可访问');
      await user.type(screen.getByLabelText('输入你的问题'), '部分失效双参数不应静默提交');
      await user.click(screen.getByRole('button', { name: '发送提问' }));
      expect(submittedBodies).toHaveLength(1);
    });
  });

  describe('P1 · TC-37/TC-39 Dashboard inline session creation race protection', () => {
    function createDeferredSessionCreateFetch(
      store: MockPlatformStore,
      options?: { failNext?: boolean }
    ) {
      const baseFetch = store.createFetch({ getPersona: () => 'alice' });
      const pendingResolvers: Array<() => void> = [];
      let abortedCount = 0;

      const customFetch: typeof globalThis.fetch = async (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url, 'http://localhost');

        if (req.method === 'POST' && url.pathname === '/api/v1/sessions') {
          req.signal.addEventListener('abort', () => {
            abortedCount += 1;
          });
          const res = options?.failNext
            ? new Response(
                JSON.stringify({
                  code: 'INTERNAL_ERROR',
                  message: '旧空间模拟创建失败',
                  requestId: 'req-dash-fail',
                  details: [],
                }),
                { status: 500, headers: { 'Content-Type': 'application/json' } }
              )
            : await baseFetch(req);
          const clone = res.clone();
          await new Promise<void>((resolve) => {
            pendingResolvers.push(resolve);
          });
          return clone;
        }
        return baseFetch(req);
      };

      return {
        customFetch,
        getAbortedCount: () => abortedCount,
        waitForPending: async () => {
          await waitFor(() => expect(pendingResolvers.length).toBeGreaterThan(0));
        },
        releaseNext: async () => {
          await act(async () => {
            pendingResolvers.shift()?.();
          });
        },
      };
    }

    it('ignores delayed 201 from Space A after switching to Space B (A -> B)', async () => {
      const store = new MockPlatformStore();
      const harness = createDeferredSessionCreateFetch(store);
      const user = userEvent.setup();

      render(
        <MemoryRouter initialEntries={['/']}>
          <AppProvider initialMode="mock" mockStore={store} customFetch={harness.customFetch}>
            <LocationProbe />
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      const spaceSelect = screen.getByLabelText('当前空间') as HTMLSelectElement;
      await waitFor(() => expect(spaceSelect.value).toBe(SPACE_PERSONAL_ID));

      await user.click(await screen.findByTestId('dashboard-new-session-btn'));
      await user.type(screen.getByLabelText('新对话主题'), 'A 空间竞态会话');
      await user.click(screen.getByRole('button', { name: '开始对话' }));
      await harness.waitForPending();

      // Switch to Space B before A's 201 resolves
      await user.selectOptions(spaceSelect, SPACE_TEAM_ID);
      await waitFor(() => expect(spaceSelect.value).toBe(SPACE_TEAM_ID));

      // Release A's delayed 201
      await harness.releaseNext();
      await new Promise((r) => setTimeout(r, 30));

      expect(harness.getAbortedCount()).toBe(1);
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/');
      expect(spaceSelect.value).toBe(SPACE_TEAM_ID);
      expect(screen.queryByTestId(/session-detail-/)).not.toBeInTheDocument();
    });

    it('ignores stale 201 from earlier Space A visit after A -> B -> A round-trip', async () => {
      const store = new MockPlatformStore();
      const harness = createDeferredSessionCreateFetch(store);
      const user = userEvent.setup();

      render(
        <MemoryRouter initialEntries={['/']}>
          <AppProvider initialMode="mock" mockStore={store} customFetch={harness.customFetch}>
            <LocationProbe />
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      const spaceSelect = screen.getByLabelText('当前空间') as HTMLSelectElement;
      await waitFor(() => expect(spaceSelect.value).toBe(SPACE_PERSONAL_ID));

      await user.click(await screen.findByTestId('dashboard-new-session-btn'));
      await user.type(screen.getByLabelText('新对话主题'), 'A 空间往返竞态');
      await user.click(screen.getByRole('button', { name: '开始对话' }));
      await harness.waitForPending();

      // Switch A -> B -> A before original request finishes
      await user.selectOptions(spaceSelect, SPACE_TEAM_ID);
      await waitFor(() => expect(spaceSelect.value).toBe(SPACE_TEAM_ID));
      await user.selectOptions(spaceSelect, SPACE_PERSONAL_ID);
      await waitFor(() => expect(spaceSelect.value).toBe(SPACE_PERSONAL_ID));

      await harness.releaseNext();
      await new Promise((r) => setTimeout(r, 30));

      // Must remain on Dashboard (not hijacked into abandoned session)
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/');
      expect(screen.queryByTestId(/session-detail-/)).not.toBeInTheDocument();
    });

    it('ignores delayed failure response from Space A after switching to Space B', async () => {
      const store = new MockPlatformStore();
      const harness = createDeferredSessionCreateFetch(store, { failNext: true });
      const user = userEvent.setup();

      render(
        <MemoryRouter initialEntries={['/']}>
          <AppProvider initialMode="mock" mockStore={store} customFetch={harness.customFetch}>
            <LocationProbe />
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      const spaceSelect = screen.getByLabelText('当前空间') as HTMLSelectElement;
      await waitFor(() => expect(spaceSelect.value).toBe(SPACE_PERSONAL_ID));

      await user.click(await screen.findByTestId('dashboard-new-session-btn'));
      await user.type(screen.getByLabelText('新对话主题'), 'A 空间失败竞态');
      await user.click(screen.getByRole('button', { name: '开始对话' }));
      await harness.waitForPending();

      await user.selectOptions(spaceSelect, SPACE_TEAM_ID);
      await waitFor(() => expect(spaceSelect.value).toBe(SPACE_TEAM_ID));

      await harness.releaseNext();
      await new Promise((r) => setTimeout(r, 30));

      expect(screen.queryByText(/旧空间模拟创建失败/)).not.toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/');
    });
  });

  describe('P2 · TC-11 SpacesPage URL filter single source of truth', () => {
    it('resets status filter to ACTIVE when returning to /spaces from /spaces?status=ARCHIVED and supports Back/Forward', async () => {
      const store = new MockPlatformStore();
      const user = userEvent.setup();

      render(
        <MemoryRouter initialEntries={['/spaces?status=ARCHIVED']}>
          <AppProvider initialMode="mock" mockStore={store}>
            <LocationProbe />
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      const statusSelect = (await screen.findByLabelText('状态')) as HTMLSelectElement;
      expect(statusSelect.value).toBe('ARCHIVED');

      // Click sidebar "我的空间" (/spaces) -> filter MUST reset to ACTIVE
      await user.click(screen.getByRole('link', { name: '我的空间' }));
      await waitFor(() => expect(statusSelect.value).toBe('ACTIVE'));
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/spaces');

      // Change filter to ARCHIVED -> then ALL -> test browser Back & Forward
      await user.selectOptions(statusSelect, 'ARCHIVED');
      await waitFor(() =>
        expect(screen.getByTestId('location-probe')).toHaveTextContent('/spaces?status=ARCHIVED')
      );
      await user.selectOptions(statusSelect, 'ALL');
      await waitFor(() =>
        expect(screen.getByTestId('location-probe')).toHaveTextContent('/spaces?status=ALL')
      );

      await user.click(screen.getByTestId('nav-back-btn'));
      await waitFor(() => expect(statusSelect.value).toBe('ARCHIVED'));

      await user.click(screen.getByTestId('nav-forward-btn'));
      await waitFor(() => expect(statusSelect.value).toBe('ALL'));
    });
  });

  describe('P2 · TC-37 Dashboard KB aggregation across pages, date grouping & inline session create', () => {
    it('aggregates searchable count across all active KBs even when server returns 6 per page (total=7)', async () => {
      const store = new MockPlatformStore();
      const baseFetch = store.createFetch({ getPersona: () => 'alice' });
      const sevenKbs = Array.from({ length: 7 }, (_, i) =>
        makeKb(i + 1, {
          spaceId: SPACE_PERSONAL_ID,
          searchableResourceCount: i < 6 ? 0 : 2,
          resourceCount: i < 6 ? 0 : 2,
        })
      );

      const pagedFetch: typeof globalThis.fetch = async (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url, 'http://localhost');
        if (req.method === 'GET' && url.pathname === '/api/v1/sessions') {
          return new Response(JSON.stringify({ items: [], page: 1, pageSize: 8, total: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (
          req.method === 'GET' &&
          url.pathname === `/api/v1/spaces/${SPACE_PERSONAL_ID}/knowledge-bases`
        ) {
          const page = Number(url.searchParams.get('page') ?? '1');
          const cappedSize = 6;
          const start = (page - 1) * cappedSize;
          return new Response(
            JSON.stringify({
              items: sevenKbs.slice(start, start + cappedSize),
              page,
              pageSize: cappedSize,
              total: sevenKbs.length,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return baseFetch(req);
      };

      render(
        <MemoryRouter initialEntries={['/']}>
          <AppProvider initialMode="mock" mockStore={store} customFetch={pagedFetch}>
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      // Even though first 6 KBs have 0 searchable docs, 7th KB on page 2 has 2 -> must NOT say "先添加一份资料"
      expect(await screen.findByText('用已有资料开始提问')).toBeInTheDocument();
      expect(screen.getByText(/当前空间已有 2 份可提问资料/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: '管理知识库（共 7 个） →' })).toBeInTheDocument();
    });

    it('renders 今天 / 昨天 / 更早 session groups and creates a new session inline from Dashboard', async () => {
      const store = new MockPlatformStore();
      const baseFetch = store.createFetch({ getPersona: () => 'alice' });
      const now = Date.now();
      const todayIso = new Date(now - 60_000).toISOString();
      const yesterdayIso = new Date(now - 24 * 60 * 60 * 1000).toISOString();
      const earlierIso = new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString();

      const groupedSessions: Session[] = [
        {
          id: '88888888-8888-4888-8888-888888880101',
          spaceId: SPACE_PERSONAL_ID,
          title: '今日策略复盘',
          status: 'ACTIVE',
          ownerUserId: USER_ALICE_ID,
          taskCount: 3,
          createdAt: todayIso,
          updatedAt: todayIso,
        },
        {
          id: '88888888-8888-4888-8888-888888880102',
          spaceId: SPACE_PERSONAL_ID,
          title: '昨日架构评审',
          status: 'ACTIVE',
          ownerUserId: USER_ALICE_ID,
          taskCount: 1,
          createdAt: yesterdayIso,
          updatedAt: yesterdayIso,
        },
        {
          id: '88888888-8888-4888-8888-888888880103',
          spaceId: SPACE_PERSONAL_ID,
          title: '早期资料梳理',
          status: 'ACTIVE',
          ownerUserId: USER_ALICE_ID,
          taskCount: 2,
          createdAt: earlierIso,
          updatedAt: earlierIso,
        },
      ];

      const customFetch: typeof globalThis.fetch = async (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url, 'http://localhost');
        if (req.method === 'GET' && url.pathname === '/api/v1/sessions') {
          return new Response(
            JSON.stringify({ items: groupedSessions, page: 1, pageSize: 8, total: 3 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return baseFetch(req);
      };

      const user = userEvent.setup();
      render(
        <MemoryRouter initialEntries={['/']}>
          <AppProvider initialMode="mock" mockStore={store} customFetch={customFetch}>
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      const recentSection = await screen.findByTestId('dashboard-recent-sessions');
      expect(await within(recentSection).findByText('今天')).toBeInTheDocument();
      expect(within(recentSection).getByText('昨天')).toBeInTheDocument();
      expect(within(recentSection).getByText('更早')).toBeInTheDocument();
      expect(within(recentSection).getByRole('link', { name: '今日策略复盘' })).toBeInTheDocument();
      expect(within(recentSection).getByRole('link', { name: '昨日架构评审' })).toBeInTheDocument();
      expect(within(recentSection).getByRole('link', { name: '早期资料梳理' })).toBeInTheDocument();

      // Inline create navigates directly to new SessionDetailPage
      await user.click(screen.getByTestId('dashboard-new-session-btn'));
      await user.type(screen.getByLabelText('新对话主题'), '首页内联新会话');
      await user.click(screen.getByRole('button', { name: '开始对话' }));

      expect(await screen.findByRole('heading', { name: '首页内联新会话' })).toBeInTheDocument();
    });
  });

  describe('P2 · TC-40 ActionMenu keyboard navigation & TC-38 session restore flow', () => {
    it('supports Enter open -> first enabled focus -> ArrowDown/ArrowUp skipping disabled -> Home/End -> Escape focus restore', async () => {
      const user = userEvent.setup();
      const onSecond = vi.fn();
      const onLast = vi.fn();
      const items: ActionMenuItem[] = [
        { key: 'disabled-first', label: '禁用项一', disabled: true, onClick: vi.fn() },
        { key: 'link-item', label: '查看详情', to: '/details' },
        { key: 'disabled-mid', label: '禁用项二', disabled: true, onClick: vi.fn() },
        { key: 'action-item', label: '重命名', onClick: onSecond },
        { key: 'danger-item', label: '删除', danger: true, onClick: onLast },
      ];

      render(
        <MemoryRouter>
          <ActionMenu label="更多操作" items={items} triggerTestId="am-trigger" menuTestId="am-menu" />
        </MemoryRouter>
      );

      const trigger = screen.getByTestId('am-trigger');
      trigger.focus();
      expect(trigger).toHaveFocus();

      // Enter opens menu and immediately focuses first ENABLED item (skipping disabled-first)
      await user.keyboard('{Enter}');
      expect(screen.getByTestId('am-menu')).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: '查看详情' })).toHaveFocus();

      // ArrowDown skips disabled-mid and focuses '重命名'
      await user.keyboard('{ArrowDown}');
      expect(screen.getByRole('menuitem', { name: '重命名' })).toHaveFocus();

      // End focuses last enabled ('删除'), ArrowDown wraps to first enabled ('查看详情')
      await user.keyboard('{End}');
      expect(screen.getByRole('menuitem', { name: '删除' })).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(screen.getByRole('menuitem', { name: '查看详情' })).toHaveFocus();

      // ArrowUp wraps to last enabled ('删除'), Home returns to first enabled
      await user.keyboard('{ArrowUp}');
      expect(screen.getByRole('menuitem', { name: '删除' })).toHaveFocus();
      await user.keyboard('{Home}');
      expect(screen.getByRole('menuitem', { name: '查看详情' })).toHaveFocus();

      // Escape closes menu and restores focus to trigger
      await user.keyboard('{Escape}');
      expect(screen.queryByTestId('am-menu')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();

      // ArrowUp on closed trigger opens and focuses last enabled item; Enter activates & restores focus
      await user.keyboard('{ArrowUp}');
      expect(screen.getByRole('menuitem', { name: '删除' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(onLast).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('am-menu')).not.toBeInTheDocument();
      await waitFor(() => expect(trigger).toHaveFocus());
    });

    it('archives a session via keyboard ActionMenu and restores it from SessionDetailPage archived banner (TC-38)', async () => {
      const store = new MockPlatformStore();
      const user = userEvent.setup();

      render(
        <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`]}>
          <AppProvider initialMode="mock" mockStore={store}>
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();
      const trigger = screen.getByTestId('session-header-menu-btn');
      trigger.focus();

      // Open via Enter (focuses '重命名'), ArrowDown to '归档会话', Enter to archive
      await user.keyboard('{Enter}');
      expect(screen.getByTestId('session-detail-rename-btn')).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(screen.getByTestId('session-detail-archive-btn')).toHaveFocus();
      await user.keyboard('{Enter}');

      const archivedBanner = await screen.findByTestId('session-archived-banner');
      expect(archivedBanner).toHaveTextContent('当前会话已归档');
      expect(screen.queryByTestId('task-launch-card')).not.toBeInTheDocument();

      // Restore session from archived detail banner
      await user.click(within(archivedBanner).getByRole('button', { name: '恢复会话' }));
      expect(await screen.findByTestId('session-detail-notice')).toHaveTextContent(
        '已恢复会话，可以继续提问'
      );
      expect(await screen.findByTestId('task-launch-card')).toBeInTheDocument();
    });
  });
});

describe('Scope resolution and paginated selectors', () => {
  it('does not broaden an unavailable saved or previous scope to unrelated KBs', () => {
    const active = [makeKb(1)];
    const unavailable = [makeKb(2).id];
    expect(resolveKbScope({ active, saved: unavailable }).ids).toEqual([]);
    expect(resolveKbScope({ active, previous: unavailable }).ids).toEqual([]);
    expect(resolveKbScope({ active }).ids).toEqual([makeKb(1).id]);
  });

  it('requires manual reselection when any explicitly selected KB becomes inactive', () => {
    const active = [makeKb(1)];
    const explicit = [makeKb(1).id, makeKb(2).id];
    expect(resolveKbScope({ active, explicit })).toEqual({ ids: [], blocked: true });
    expect(resolveKbScope({ active, explicit, manual: [makeKb(1).id] }))
      .toEqual({ ids: [makeKb(1).id], blocked: false });
  });

  it('deduplicates overlapping pages and stops if the server repeats a page', async () => {
    const fetchPage = vi.fn(async (page: number) => ({
      items: page === 1 ? [makeKb(1), makeKb(2)] : [makeKb(2), makeKb(3)],
      total: 4,
    }));
    const result = await loadPagedOptions(fetchPage, new AbortController().signal);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(result.byId.size).toBe(3);
    expect(result.complete).toBe(false);
  });

  it('does not fetch another page after a space switch aborts a request', async () => {
    const controller = new AbortController();
    const fetchPage = vi.fn(async () => {
      controller.abort();
      return { items: [makeKb(1)], total: 5 };
    });
    await expect(loadPagedOptions(fetchPage, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('opens KB scope selector and applies prefill when adjustScope=1 arrives on an already-mounted SessionDetailPage', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();
    function AdjustScopeTrigger(): React.ReactElement {
      const navigate = useNavigate();
      return (
        <button
          type="button"
          data-testid="goto-adjust-scope-btn"
          onClick={() =>
            navigate(
              `/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}?prefill=${encodeURIComponent('重查参数变更')}&adjustScope=1`
            )
          }
        >
          adjust
        </button>
      );
    }

    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_TEAM_ID}/sessions/${SESSION_TEAM_ID}`]}>
        <AppProvider initialMode="mock" mockStore={store}>
          <AdjustScopeTrigger />
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId(`session-detail-${SESSION_TEAM_ID}`)).toBeInTheDocument();
    expect(screen.queryByTestId('kb-scope-selector')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('goto-adjust-scope-btn'));
    expect(await screen.findByTestId('kb-scope-selector')).toBeInTheDocument();
    expect(screen.getByLabelText('输入你的问题')).toHaveValue('重查参数变更');
  });
});
