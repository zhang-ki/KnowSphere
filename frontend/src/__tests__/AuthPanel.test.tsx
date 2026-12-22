import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AppProvider } from '../context/AppContext';

describe('Live mode AuthPanel (QQ email registration & login)', () => {
  it('renders AuthPanel on 401 UNAUTHENTICATED and completes email registration flow', async () => {
    const user = userEvent.setup();
    let authenticated = false;

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/api/v1/me')) {
        if (!authenticated) {
          return new Response(
            JSON.stringify({
              error: {
                code: 'UNAUTHENTICATED',
                message: '请先登录',
                requestId: 'req_auth_401',
                details: [],
              },
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            user: {
              id: 'u-1',
              externalSubject: 'email:2959129749@qq.com',
              displayName: '测试用户',
              email: '2959129749@qq.com',
              status: 'ACTIVE',
            },
            personalSpaceId: 'sp-1',
            spaces: [
              {
                id: 'sp-1',
                name: '我的个人空间',
                type: 'PERSONAL',
                organizationId: null,
                ownerUserId: 'u-1',
                status: 'ACTIVE',
                role: 'OWNER',
                createdAt: '2026-11-26T00:00:00Z',
                updatedAt: '2026-11-26T00:00:00Z',
              },
            ],
            organizations: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/v1/auth/send-code')) {
        return new Response(
          JSON.stringify({
            email: '2959129749@qq.com',
            purpose: 'REGISTER',
            expiresInSeconds: 600,
            cooldownSeconds: 60,
            message: '验证码已发送至 2959129749@qq.com',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/v1/auth/register')) {
        authenticated = true;
        return new Response(JSON.stringify({ acceptedInvitations: 0 }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    try {
      render(
        <MemoryRouter initialEntries={['/']}>
          <AppProvider initialMode="live">
            <AppRoutes />
          </AppProvider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('auth-panel')).toBeInTheDocument();

      await user.click(screen.getByRole('tab', { name: '邮箱注册' }));
      await user.type(screen.getByLabelText('邮箱地址'), '2959129749@qq.com');
      await user.click(screen.getByRole('button', { name: '发送验证码' }));
      expect(await screen.findByTestId('auth-info')).toHaveTextContent('验证码已发送');

      await user.type(screen.getByLabelText('邮箱验证码（6 位数字）'), '123456');
      await user.type(screen.getByLabelText('登录密码（至少 8 位）'), 'StrongPass123!');
      await user.click(screen.getByRole('button', { name: '完成注册并登录' }));

      await waitFor(() => {
        expect(screen.getByTestId('current-actor-summary')).toHaveTextContent('测试用户');
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('redirects /login to the workspace home instead of 404 once authenticated', async () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProvider initialMode="mock">
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('dashboard-new-session-btn')).toBeInTheDocument();
    expect(screen.queryByText(/404|页面不存在/)).not.toBeInTheDocument();
  });
});
