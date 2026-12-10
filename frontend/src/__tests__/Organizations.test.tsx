import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';

function renderOrgs(initialRoute = '/organizations') {
  const store = new MockPlatformStore();
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppProvider initialMode="mock" mockStore={store}>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('Organizations list, pagination, creation with Idempotency-Key & empty states', () => {
  it('lists organizations with pagination and opens detail with team spaces', async () => {
    const user = userEvent.setup();
    renderOrgs('/organizations');

    expect(
      await screen.findByTestId('org-card-22222222-2222-4222-8222-222222222201')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('org-card-22222222-2222-4222-8222-222222222202')
    ).toBeInTheDocument();

    // Change pageSize to 1 and navigate to page 2
    await user.selectOptions(screen.getByLabelText('每页'), '1');
    await waitFor(() => {
      expect(screen.getByTestId('pagination-controls')).toHaveTextContent('第 1 / 2 页（共 2 条）');
    });

    await user.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() => {
      expect(screen.getByTestId('pagination-controls')).toHaveTextContent('第 2 / 2 页（共 2 条）');
    });
    expect(
      screen.getByTestId('org-card-22222222-2222-4222-8222-222222222202')
    ).toBeInTheDocument();

    // Navigate to empty organization detail
    await user.click(screen.getByRole('link', { name: '未来探索实验室' }));
    expect(await screen.findByTestId('empty-state')).toHaveTextContent('暂无团队空间');
  });

  it('creates an organization with Idempotency-Key and surfaces 409 CONFLICT cleanly', async () => {
    const user = userEvent.setup();
    renderOrgs('/organizations');

    await screen.findByTestId('org-card-22222222-2222-4222-8222-222222222201');

    const nameInput = screen.getByLabelText('组织名称');
    const slugInput = screen.getByLabelText('组织短标识');
    await user.click(screen.getByText('高级选项'));
    const idemInput = screen.getByLabelText('请求幂等键（Idempotency-Key）') as HTMLInputElement;

    await user.clear(idemInput);
    await user.type(idemInput, 'fixed-org-idem-key');
    await user.type(nameInput, '光子研究院');
    await user.type(slugInput, 'photon-research');
    await user.click(screen.getByRole('button', { name: '创建组织' }));

    expect(await screen.findByText(/已创建组织「光子研究院」/)).toBeInTheDocument();
    expect(await screen.findByText(/photon-research/)).toBeInTheDocument();

    // Reuse same Idempotency-Key with a DIFFERENT payload -> 409 CONFLICT
    await user.clear(idemInput);
    await user.type(idemInput, 'fixed-org-idem-key');
    await user.type(nameInput, '冲突测试组织');
    await user.type(slugInput, 'conflict-org');
    await user.click(screen.getByRole('button', { name: '创建组织' }));

    const conflictAlert = await screen.findByTestId('error-conflict');
    expect(conflictAlert).toHaveTextContent('CONFLICT');
    expect(conflictAlert).toHaveTextContent('req_01j8a000409a');

    // Click recovery button to rotate key and clear conflict alert
    await user.click(screen.getByRole('button', { name: '重试提交' }));
    expect(screen.queryByTestId('error-conflict')).not.toBeInTheDocument();
    expect(idemInput.value).not.toBe('fixed-org-idem-key');
  });
});
