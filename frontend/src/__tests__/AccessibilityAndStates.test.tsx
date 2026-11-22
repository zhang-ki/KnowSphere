import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';
import errorFixtures from '../../../contracts/platform/fixtures/error-responses.json';
import type { ErrorResponse } from '../api/types';

describe('Accessibility landmarks, keyboard navigation & standard ErrorResponse rendering', () => {
  it('provides semantic landmarks, skip link, labeled controls, and keyboard focus navigation', async () => {
    const user = userEvent.setup();
    const store = new MockPlatformStore();

    render(
      <MemoryRouter initialEntries={['/organizations']}>
        <AppProvider initialMode="mock" mockStore={store}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();

    const skipLink = screen.getByRole('link', { name: '跳转到主内容' });
    expect(skipLink).toHaveAttribute('href', '#main-content');

    // Keyboard tab moves focus cleanly across top bar controls
    await user.tab();
    expect(skipLink).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: /KnowSphere/ })).toHaveFocus();

    // Form inputs are reachable by accessible labels
    expect(await screen.findByLabelText('组织名称')).toBeInTheDocument();
    expect(screen.getByLabelText('组织标识（slug）')).toBeInTheDocument();
    expect(screen.getByLabelText('Idempotency-Key（幂等键）')).toBeInTheDocument();
  });

  it('renders loading skeleton first and then renders generic 500 ErrorResponse with code, message, and requestId', async () => {
    const store = new MockPlatformStore();
    const fetchWith500 = store.createFetch({
      getPersona: () => 'alice',
      getDelayMs: () => 25,
      getInjectedError: (_method, pathname) => {
        if (pathname === '/api/v1/spaces') {
          return {
            status: 500,
            body: errorFixtures.cases.internalError500.response as ErrorResponse,
          };
        }
        return null;
      },
    });

    render(
      <MemoryRouter initialEntries={['/spaces']}>
        <AppProvider initialMode="mock" mockStore={store} customFetch={fetchWith500}>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    // Loading skeleton is immediately visible with aria-live="polite"
    const skeleton = await screen.findByTestId('loading-skeleton');
    expect(skeleton).toHaveAttribute('aria-live', 'polite');

    // Generic 500 ErrorResponse renders code, message, and requestId
    const alert = await screen.findByTestId('error-response');
    expect(alert).toHaveTextContent('INTERNAL_ERROR');
    expect(alert).toHaveTextContent('req_01j8a000500');
    expect(alert).toHaveTextContent('平台处理请求时发生内部错误');
  });
});
