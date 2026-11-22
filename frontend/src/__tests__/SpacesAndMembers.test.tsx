import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { type MockPersonaId, MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';

function renderSpaces(initialRoute = '/spaces', persona: MockPersonaId = 'alice') {
  const store = new MockPlatformStore();
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppProvider initialMode="mock" initialPersona={persona} mockStore={store}>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('Spaces creation, member CRUD, role controls, and 403 rejection handling', () => {
  it('filters and creates a new TEAM space and displays personal & team spaces', async () => {
    const user = userEvent.setup();
    renderSpaces('/spaces');

    expect(
      await screen.findByTestId('space-card-33333333-3333-4333-8333-333333333301')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('space-card-33333333-3333-4333-8333-333333333302')
    ).toBeInTheDocument();

    // Create new TEAM space under 星图研究院
    await user.type(screen.getByLabelText('空间名称'), 'AI 安全研究组');
    await user.selectOptions(
      screen.getByLabelText('所属组织（TEAM 必填）'),
      '22222222-2222-4222-8222-222222222201'
    );
    await user.click(screen.getByRole('button', { name: '创建空间' }));

    expect(await screen.findByText(/已创建团队空间「AI 安全研究组」/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'AI 安全研究组' })).toBeInTheDocument();
  });

  it('adds member, handles 409 duplicate member, patches role, and removes member', async () => {
    const user = userEvent.setup();
    renderSpaces('/spaces/33333333-3333-4333-8333-333333333302/members', 'alice');

    expect(
      await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111101')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('member-row-11111111-1111-4111-8111-111111111102')
    ).toBeInTheDocument();

    // Add Carol as VIEWER
    await user.type(
      screen.getByLabelText('目标用户 UUID'),
      '11111111-1111-4111-8111-111111111103'
    );
    await user.selectOptions(screen.getByLabelText('分配角色'), 'VIEWER');
    await user.click(screen.getByRole('button', { name: '添加成员' }));

    expect(await screen.findByText(/已添加成员「陈雪 \(Carol\)」/)).toBeInTheDocument();
    const carolRow = await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111103');

    // Attempt to add Carol again -> 409 CONFLICT
    await user.type(
      screen.getByLabelText('目标用户 UUID'),
      '11111111-1111-4111-8111-111111111103'
    );
    await user.click(screen.getByRole('button', { name: '添加成员' }));
    const conflictAlert = await screen.findByTestId('error-conflict');
    expect(conflictAlert).toHaveTextContent('该用户已是当前空间的活跃成员');

    // Update Carol's role from VIEWER -> CONTRIBUTOR
    const carolRoleSelect = within(carolRow).getByLabelText('修改 陈雪 (Carol) 的角色');
    await user.selectOptions(carolRoleSelect, 'CONTRIBUTOR');
    await user.click(within(carolRow).getByRole('button', { name: '更新角色' }));

    expect(
      await screen.findByText(/已将「陈雪 \(Carol\)」的角色更新为 CONTRIBUTOR/)
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByTestId('member-row-11111111-1111-4111-8111-111111111103')
      ).toHaveTextContent('CONTRIBUTOR');
    });

    // Remove Carol -> status REMOVED
    const updatedCarolRow = screen.getByTestId(
      'member-row-11111111-1111-4111-8111-111111111103'
    );
    await user.click(within(updatedCarolRow).getByRole('button', { name: '移除成员' }));
    expect(await screen.findByText(/已移除成员「陈雪 \(Carol\)」/)).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByTestId('member-row-11111111-1111-4111-8111-111111111103')
      ).toHaveTextContent('REMOVED');
    });
  });

  it('disables member mutation buttons for EDITOR/VIEWER roles per server capability', async () => {
    renderSpaces('/spaces/33333333-3333-4333-8333-333333333302/members', 'bob');

    const notice = await screen.findByTestId('permission-readonly-notice');
    expect(notice).toHaveTextContent('EDITOR');

    expect(screen.getByRole('button', { name: '添加成员' })).toBeDisabled();
    const bobRow = await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111102');
    expect(within(bobRow).getByRole('button', { name: '更新角色' })).toBeDisabled();
    expect(within(bobRow).getByRole('button', { name: '移除成员' })).toBeDisabled();
  });

  it('renders 403 FORBIDDEN alert on unauthorized space access and ADMIN-over-OWNER mutation', async () => {
    const user = userEvent.setup();

    // Case 1: Bob navigates directly to restricted space 3303 -> 403 FORBIDDEN
    const view1 = renderSpaces('/spaces/33333333-3333-4333-8333-333333333303/members', 'bob');
    const forbidden1 = await screen.findByTestId('error-forbidden');
    expect(forbidden1).toHaveTextContent('FORBIDDEN');
    expect(forbidden1).toHaveTextContent('req_01j8a000403');
    view1.unmount();

    // Case 2: David (ADMIN in 3303) attempts to demote OWNER Eva -> server returns 403 FORBIDDEN
    renderSpaces('/spaces/33333333-3333-4333-8333-333333333303/members', 'david');
    const evaRow = await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111105');
    await user.selectOptions(within(evaRow).getByLabelText('修改 吴琳 (Eva) 的角色'), 'VIEWER');
    await user.click(within(evaRow).getByRole('button', { name: '更新角色' }));

    const forbidden2 = await screen.findByTestId('error-forbidden');
    expect(forbidden2).toHaveTextContent('ADMIN 无权修改 OWNER 成员或授予 OWNER 角色');
  });
});
