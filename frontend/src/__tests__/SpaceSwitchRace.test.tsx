import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';

const SPACE_A_ID = '33333333-3333-4333-8333-333333333301';
const SPACE_B_ID = '33333333-3333-4333-8333-333333333302';

interface DeferredEntry {
  resolve: () => void;
}

function createDeferredSpaceFetch(store: MockPlatformStore) {
  const baseFetch = store.createFetch({ getPersona: () => 'alice' });
  const deferredByPath = new Map<string, DeferredEntry[]>();
  const abortedPaths: string[] = [];

  const controlledFetch: typeof globalThis.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;

    if (
      path.startsWith(`/api/v1/spaces/${SPACE_A_ID}`) ||
      path.startsWith(`/api/v1/spaces/${SPACE_B_ID}`)
    ) {
      const res = await baseFetch(req);
      const clone = res.clone();
      await new Promise<void>((resolve) => {
        req.signal.addEventListener('abort', () => {
          abortedPaths.push(path);
        });
        const list = deferredByPath.get(path) ?? [];
        list.push({ resolve });
        deferredByPath.set(path, list);
      });
      return clone;
    }
    return baseFetch(req);
  };

  async function waitForInFlight(path: string): Promise<void> {
    await waitFor(() => {
      expect(deferredByPath.get(path)?.length ?? 0).toBeGreaterThan(0);
    });
  }

  async function releaseSpace(spaceId: string): Promise<void> {
    await act(async () => {
      for (const path of [`/api/v1/spaces/${spaceId}`, `/api/v1/spaces/${spaceId}/members`]) {
        for (const entry of deferredByPath.get(path)?.splice(0) ?? []) {
          entry.resolve();
        }
      }
    });
  }

  return { controlledFetch, abortedPaths, waitForInFlight, releaseSpace };
}

describe('Fast space switching race-condition protection (no stale cache leakage)', () => {
  it('prevents out-of-order Space A detail response from overwriting Space B', async () => {
    const store = new MockPlatformStore();
    const { controlledFetch, abortedPaths, waitForInFlight, releaseSpace } =
      createDeferredSpaceFetch(store);

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_A_ID}`]}>
        <AppProvider initialMode="mock" mockStore={store} customFetch={controlledFetch}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const spaceSelect = screen.getByLabelText('当前空间上下文');
    await waitFor(() => expect(spaceSelect).toBeEnabled());
    await waitForInFlight(`/api/v1/spaces/${SPACE_A_ID}`);
    expect(screen.queryByTestId(`space-detail-${SPACE_A_ID}`)).not.toBeInTheDocument();

    // Switch immediately to Space B before Space A resolves
    await user.selectOptions(spaceSelect, SPACE_B_ID);
    await waitForInFlight(`/api/v1/spaces/${SPACE_B_ID}`);
    await waitForInFlight(`/api/v1/spaces/${SPACE_B_ID}/members`);

    // Resolve Space B first, then resolve delayed Space A out-of-order
    await releaseSpace(SPACE_B_ID);
    expect(await screen.findByTestId(`space-detail-${SPACE_B_ID}`)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '产品研究组' })).toBeInTheDocument();

    await releaseSpace(SPACE_A_ID);

    expect(abortedPaths).toContain(`/api/v1/spaces/${SPACE_A_ID}`);
    expect(screen.getByTestId(`space-detail-${SPACE_B_ID}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`space-detail-${SPACE_A_ID}`)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '我的个人空间' })).not.toBeInTheDocument();
  });

  it('clears Space A member list immediately upon switching to Space B while Space B is loading', async () => {
    const store = new MockPlatformStore();
    const { controlledFetch, waitForInFlight, releaseSpace } = createDeferredSpaceFetch(store);

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_A_ID}/members`]}>
        <AppProvider initialMode="mock" mockStore={store} customFetch={controlledFetch}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const spaceSelect = screen.getByLabelText('当前空间上下文');
    await waitFor(() => expect(spaceSelect).toBeEnabled());
    await waitForInFlight(`/api/v1/spaces/${SPACE_A_ID}`);
    await waitForInFlight(`/api/v1/spaces/${SPACE_A_ID}/members`);
    await releaseSpace(SPACE_A_ID);

    expect(await screen.findByTestId(`space-members-${SPACE_A_ID}`)).toBeInTheDocument();
    expect(screen.getByText('我的个人空间 — 成员与角色')).toBeInTheDocument();

    await user.selectOptions(spaceSelect, SPACE_B_ID);

    // Space A's rendered member table must vanish immediately while Space B is loading
    expect(screen.queryByTestId(`space-members-${SPACE_A_ID}`)).not.toBeInTheDocument();
    expect(screen.getByTestId('loading-skeleton')).toBeInTheDocument();

    await waitForInFlight(`/api/v1/spaces/${SPACE_B_ID}`);
    await waitForInFlight(`/api/v1/spaces/${SPACE_B_ID}/members`);
    await releaseSpace(SPACE_B_ID);

    expect(await screen.findByTestId(`space-members-${SPACE_B_ID}`)).toBeInTheDocument();
    expect(
      await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111102')
    ).toBeInTheDocument();
  });

  it('ignores out-of-order Space A /members response arriving after Space B /members already rendered', async () => {
    const store = new MockPlatformStore();
    const { controlledFetch, abortedPaths, waitForInFlight, releaseSpace } =
      createDeferredSpaceFetch(store);

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={[`/spaces/${SPACE_A_ID}/members`]}>
        <AppProvider initialMode="mock" mockStore={store} customFetch={controlledFetch}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const spaceSelect = screen.getByLabelText('当前空间上下文');
    await waitFor(() => expect(spaceSelect).toBeEnabled());
    await waitForInFlight(`/api/v1/spaces/${SPACE_A_ID}`);
    await waitForInFlight(`/api/v1/spaces/${SPACE_A_ID}/members`);

    // Immediately switch Space A -> Space B while Space A's /members is still pending
    await user.selectOptions(spaceSelect, SPACE_B_ID);
    await waitForInFlight(`/api/v1/spaces/${SPACE_B_ID}`);
    await waitForInFlight(`/api/v1/spaces/${SPACE_B_ID}/members`);

    // Space B resolves first -> renders Bob & Alice
    await releaseSpace(SPACE_B_ID);
    expect(await screen.findByTestId(`space-members-${SPACE_B_ID}`)).toBeInTheDocument();
    expect(
      await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111102')
    ).toBeInTheDocument();

    // Space A resolves late -> MUST be discarded cleanly
    await releaseSpace(SPACE_A_ID);

    expect(abortedPaths).toContain(`/api/v1/spaces/${SPACE_A_ID}/members`);
    expect(screen.getByTestId(`space-members-${SPACE_B_ID}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`space-members-${SPACE_A_ID}`)).not.toBeInTheDocument();
    expect(
      screen.getByTestId('member-row-11111111-1111-4111-8111-111111111102')
    ).toBeInTheDocument();
  });
});
