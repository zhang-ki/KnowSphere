import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';

function renderShell(initialRoute = '/', options?: { mode?: 'mock' | 'live' }) {
  const store = new MockPlatformStore();
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppProvider initialMode={options?.mode ?? 'mock'} mockStore={store}>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('AppShell, Navigation, Identity & Space Context Switching', () => {
  it('prominently labels Mock mode in top bar and renders active actor and spaces', async () => {
    renderShell('/');

    expect(screen.getByTestId('api-mode-badge')).toHaveTextContent(
      'Mock 模式（未连接真实后端）'
    );

    expect(await screen.findByRole('heading', { name: '平台概览' })).toBeInTheDocument();
    expect(screen.getByTestId('current-actor-summary')).toHaveTextContent('张敏 (Alice)');
    expect(screen.getByTestId('current-actor-summary')).toHaveTextContent('我的个人空间');
  });

  it('switches identity to Bob and simulates 401 expired session with recovery', async () => {
    const user = userEvent.setup();
    renderShell('/spaces');

    await screen.findByTestId('space-card-33333333-3333-4333-8333-333333333302');

    const identitySelect = screen.getByLabelText('身份切换器（演示/401态）');
    await user.selectOptions(identitySelect, 'bob');

    await waitFor(() => {
      expect(screen.getByTestId('current-actor-summary')).toHaveTextContent('李明 (Bob)');
    });
    expect(await screen.findByText('李明的个人空间')).toBeInTheDocument();

    // Switch to 401 UNAUTHENTICATED expired session
    await user.selectOptions(identitySelect, 'expired');

    const unauthAlert = await screen.findByTestId('error-unauthenticated');
    expect(unauthAlert).toHaveTextContent('UNAUTHENTICATED');
    expect(unauthAlert).toHaveTextContent('req_01j8a000401');
    // Stale spaces must no longer remain visible when 401 is active
    expect(screen.queryByText('李明的个人空间')).not.toBeInTheDocument();

    // Recover identity
    await user.click(screen.getByRole('button', { name: '恢复认证身份' }));
    await waitFor(() => {
      expect(screen.getByTestId('current-actor-summary')).toHaveTextContent('张敏 (Alice)');
    });
  });

  it('switches space context from top bar and updates space detail route', async () => {
    const user = userEvent.setup();
    renderShell('/spaces/33333333-3333-4333-8333-333333333301');

    await screen.findByTestId('space-detail-33333333-3333-4333-8333-333333333301');

    const spaceSelect = screen.getByLabelText('当前空间上下文');
    await user.selectOptions(spaceSelect, '33333333-3333-4333-8333-333333333302');

    expect(
      await screen.findByTestId('space-detail-33333333-3333-4333-8333-333333333302')
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '产品研究组' })).toBeInTheDocument();
  });

  it('shows Live mode badge when VITE_API_MODE=live and invokes global fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'DEPENDENCY_UNAVAILABLE',
            message: 'Backend offline in test',
            requestId: 'req_live_test_503',
            details: [],
          },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )
    );

    try {
      renderShell('/', { mode: 'live' });
      expect(screen.getByTestId('api-mode-badge')).toHaveTextContent('Live 模式（直连后端 API）');
      const alert = await screen.findByTestId('error-response');
      expect(alert).toHaveTextContent('DEPENDENCY_UNAVAILABLE');
      expect(alert).toHaveTextContent('req_live_test_503');
      expect(fetchSpy).toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
