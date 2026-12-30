import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { type MockPersonaId, MockPlatformStore } from '../api/mockServer';
import { AppProvider } from '../context/AppContext';

function renderSpaces(initialRoute = '/spaces', persona: MockPersonaId = 'alice', store = new MockPlatformStore()) {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppProvider initialMode="mock" initialPersona={persona} mockStore={store}>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('Spaces creation, member CRUD, role controls, and 403 rejection handling', () => {
  const teamPath = '/spaces/33333333-3333-4333-8333-333333333302';
  const kbId = '55555555-5555-4555-8555-555555555501';

  it('keeps the archived team and its knowledge bases read-only even for the owner', async () => {
    const store = new MockPlatformStore();
    const user = userEvent.setup();
    const page = renderSpaces(teamPath, 'alice', store);
    await user.click(await screen.findByTestId('space-detail-archive-btn'));
    expect(await screen.findByTestId('kb-permission-readonly-notice')).toHaveTextContent('空间已归档');
    expect(screen.getByRole('button', { name: '创建知识库' })).toBeDisabled();
    const card = await screen.findByTestId(`kb-card-${kbId}`);
    expect(within(card).queryByRole('button', { name: '归档' })).not.toBeInTheDocument();
    const owner = store.createFetch({ getPersona: () => 'alice' });
    const res = await owner(new Request(`http://localhost/api/v1/knowledge-bases/${kbId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ARCHIVED' }),
    }));
    expect(res.status).toBe(422);
    await user.click(within(card).getByRole('link', { name: '打开知识库' }));
    expect(await screen.findByTestId('resource-permission-readonly-notice')).toHaveTextContent('空间已归档');
    expect(screen.queryByTestId('open-upload-file-modal-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('open-kb-settings-modal-btn')).not.toBeInTheDocument();
    page.unmount();
  });

  it('permits contributor uploads but not knowledge base creation', async () => {
    const store = new MockPlatformStore();
    const owner = store.createFetch({ getPersona: () => 'alice' });
    const contributor = store.createFetch({ getPersona: () => 'carol' });
    const post = (path: string, body: object) => new Request(`http://localhost/api/v1${teamPath}/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect((await owner(post('members', {
      userId: '11111111-1111-4111-8111-111111111103', role: 'CONTRIBUTOR',
    }))).status).toBe(201);
    expect((await contributor(post('knowledge-bases', { name: '不应创建' }))).status).toBe(403);
    renderSpaces(teamPath, 'carol', store);
    expect(await screen.findByTestId('kb-permission-readonly-notice')).toHaveTextContent('编辑者');
    expect(screen.getByRole('button', { name: '创建知识库' })).toBeDisabled();
    const card = await screen.findByTestId(`kb-card-${kbId}`);
    await userEvent.setup().click(within(card).getByRole('link', { name: '打开知识库' }));
    expect(await screen.findByTestId('open-upload-file-modal-btn')).toBeEnabled();
    expect(screen.queryByTestId('open-kb-settings-modal-btn')).not.toBeInTheDocument();
  });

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
    const createSection = screen.getByRole('heading', { name: '创建空间' }).closest('section') as HTMLElement;
    await user.selectOptions(
      within(createSection).getByLabelText('所属组织'),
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
      screen.getByLabelText('成员账号 ID'),
      '11111111-1111-4111-8111-111111111103'
    );
    await user.selectOptions(screen.getByLabelText('分配角色'), 'VIEWER');
    await user.click(screen.getByRole('button', { name: '添加成员' }));

    expect(await screen.findByText(/已添加成员「陈雪 \(Carol\)」/)).toBeInTheDocument();
    const carolRow = await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111103');

    // Attempt to add Carol again -> 409 CONFLICT
    await user.type(
      screen.getByLabelText('成员账号 ID'),
      '11111111-1111-4111-8111-111111111103'
    );
    await user.click(screen.getByRole('button', { name: '添加成员' }));
    const conflictAlert = await screen.findByTestId('error-conflict');
    expect(conflictAlert).toHaveTextContent('该用户已是当前空间的活跃成员');

    // Update Carol's role from VIEWER -> CONTRIBUTOR
    const carolRoleSelect = within(carolRow).getByLabelText('修改 陈雪 (Carol) 的角色');
    await user.selectOptions(carolRoleSelect, 'CONTRIBUTOR');
    await user.click(within(carolRow).getByRole('button', { name: '保存角色' }));

    expect(
      await screen.findByText(/已将「陈雪 \(Carol\)」的角色更新为 贡献者/)
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByTestId('member-row-11111111-1111-4111-8111-111111111103')
      ).toHaveTextContent('贡献者');
    });

    // Remove Carol -> status REMOVED
    const updatedCarolRow = screen.getByTestId(
      'member-row-11111111-1111-4111-8111-111111111103'
    );
    await user.click(within(updatedCarolRow).getByRole('button', { name: '移除' }));
    expect(await screen.findByText(/已移除成员「陈雪 \(Carol\)」/)).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByTestId('member-row-11111111-1111-4111-8111-111111111103')
      ).toHaveTextContent('已移除');
    });
  });

  it('disables member mutation buttons for EDITOR/VIEWER roles per server capability', async () => {
    renderSpaces('/spaces/33333333-3333-4333-8333-333333333302/members', 'bob');

    const notice = await screen.findByTestId('permission-readonly-notice');
    expect(notice).toHaveTextContent('编辑者');

    expect(screen.getByRole('button', { name: '添加成员' })).toBeDisabled();
    const bobRow = await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111102');
    expect(within(bobRow).getByRole('button', { name: '保存角色' })).toBeDisabled();
    expect(within(bobRow).getByRole('button', { name: '移除' })).toBeDisabled();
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
    await user.click(within(evaRow).getByRole('button', { name: '保存角色' }));

    const forbidden2 = await screen.findByTestId('error-forbidden');
    expect(forbidden2).toHaveTextContent('ADMIN 无权修改 OWNER 成员或授予 OWNER 角色');
  });

  it('refreshes top-bar actor role in-place without full-page skeleton wipe when updating self role', async () => {
    const user = userEvent.setup();
    renderSpaces('/spaces/33333333-3333-4333-8333-333333333302/members', 'alice');

    // Add Carol as second OWNER so Alice is allowed to demote herself
    await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111101');
    await user.type(
      screen.getByLabelText('成员账号 ID'),
      '11111111-1111-4111-8111-111111111103'
    );
    await user.selectOptions(screen.getByLabelText('分配角色'), 'OWNER');
    await user.click(screen.getByRole('button', { name: '添加成员' }));

    // Confirm page header stays mounted in-place without full-page loading skeleton wipe
    expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    await screen.findByTestId('member-row-11111111-1111-4111-8111-111111111103');

    // Alice demotes herself from OWNER -> EDITOR
    const aliceRow = screen.getByTestId('member-row-11111111-1111-4111-8111-111111111101');
    await user.selectOptions(within(aliceRow).getByLabelText('修改 张敏 (Alice) 的角色'), 'EDITOR');
    await user.click(within(aliceRow).getByRole('button', { name: '保存角色' }));

    expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    expect(await screen.findByTestId('permission-readonly-notice')).toHaveTextContent('编辑者');
  });

  it('syncs SpacesPage filters and create form defaults when searchParams change while mounted', async () => {
    const user = userEvent.setup();
    const store = new MockPlatformStore();

    render(
      <MemoryRouter initialEntries={['/spaces']}>
        <AppProvider initialMode="mock" initialPersona="alice" mockStore={store}>
          <Link to="/spaces?type=TEAM&organizationId=22222222-2222-4222-8222-222222222202">
            跳转空组织团队空间筛选
          </Link>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    expect(
      await screen.findByTestId('space-card-33333333-3333-4333-8333-333333333301')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: '跳转空组织团队空间筛选' }));

    const filterBar = screen.getByRole('search', { name: '空间列表筛选' });
    const createHeading = screen.getByRole('heading', { name: '创建空间' });
    const createSection = createHeading.closest('section') as HTMLElement;

    await waitFor(() => {
      expect(within(filterBar).getByLabelText('类型') as HTMLSelectElement).toHaveValue('TEAM');
      expect(within(filterBar).getByLabelText('所属组织') as HTMLSelectElement).toHaveValue(
        '22222222-2222-4222-8222-222222222202'
      );
      expect(within(createSection).getByLabelText('空间类型') as HTMLSelectElement).toHaveValue(
        'TEAM'
      );
      expect(
        within(createSection).getByLabelText('所属组织') as HTMLSelectElement
      ).toHaveValue('22222222-2222-4222-8222-222222222202');
    });
    expect(await screen.findByTestId('empty-state')).toHaveTextContent('没有符合条件的空间');
  });

  it('links to archived teams even when several other spaces remain active', async () => {
    const user = userEvent.setup();
    const store = new MockPlatformStore();
    const owner = store.createFetch({ getPersona: () => 'alice' });
    const created = await owner(new Request('http://localhost/api/v1/spaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'TEAM', name: '保留的工作组', organizationId: '22222222-2222-4222-8222-222222222201',
      }),
    }));
    expect(created.status).toBe(201);
    renderSpaces('/spaces', 'alice', store);
    const id = '33333333-3333-4333-8333-333333333302';
    await user.click(await screen.findByTestId(`archive-space-${id}`));
    const shortcut = await screen.findByRole('link', { name: /另有 1 个已归档空间/ });
    expect((screen.getByLabelText('当前空间') as HTMLSelectElement).options.length).toBeGreaterThan(1);
    await user.click(shortcut);
    await user.click(await screen.findByTestId(`restore-space-${id}`));
    await waitFor(() => expect(shortcut).not.toBeInTheDocument());
  });

  it('archives and restores TEAM space, hides archived space from sidebar, and keeps it searchable under 已归档', async () => {
    const user = userEvent.setup();
    renderSpaces('/spaces', 'alice');

    const personalId = '33333333-3333-4333-8333-333333333301';
    const teamId = '33333333-3333-4333-8333-333333333302';

    const teamCard = await screen.findByTestId(`space-card-${teamId}`);
    expect(screen.queryByTestId(`archive-space-${personalId}`)).not.toBeInTheDocument();

    // Select TEAM space in sidebar first, then archive it
    const sidebarSwitcher = screen.getByLabelText('当前空间') as HTMLSelectElement;
    await user.selectOptions(sidebarSwitcher, teamId);
    expect(sidebarSwitcher.value).toBe(teamId);

    await user.click(within(teamCard).getByTestId(`archive-space-${teamId}`));
    expect(await screen.findByTestId('space-action-notice')).toHaveTextContent('已归档团队空间');

    // Archived space disappears from default ACTIVE SpacesPage list AND sidebar dropdown, switching back to personal
    await waitFor(() => {
      const optionValues = Array.from(sidebarSwitcher.options).map((o) => o.value);
      expect(optionValues).not.toContain(teamId);
      expect(optionValues).toContain(personalId);
      expect(sidebarSwitcher.value).toBe(personalId);
      expect(screen.queryByTestId(`space-card-${teamId}`)).not.toBeInTheDocument();
    });

    // Still findable under 我的空间 -> 状态: 已归档
    const filterBar = screen.getByRole('search', { name: '空间列表筛选' });
    await user.selectOptions(within(filterBar).getByLabelText('状态'), 'ARCHIVED');
    const archivedCard = await screen.findByTestId(`space-card-${teamId}`);
    expect(within(archivedCard).queryByRole('button', { name: '切换到此空间' })).not.toBeInTheDocument();

    // Restore brings it back to sidebar and allows switching back immediately
    await user.click(within(archivedCard).getByTestId(`restore-space-${teamId}`));
    expect(await screen.findByTestId('space-action-notice')).toHaveTextContent('已恢复团队空间');
    await waitFor(() => {
      const optionValues = Array.from(sidebarSwitcher.options).map((o) => o.value);
      expect(optionValues).toContain(teamId);
    });
    await user.selectOptions(sidebarSwitcher, teamId);
    expect(sidebarSwitcher.value).toBe(teamId);
  });

  it('hides archive action on TEAM spaces for non-admin roles', async () => {
    renderSpaces('/spaces', 'bob');
    const teamId = '33333333-3333-4333-8333-333333333302';
    const teamCard = await screen.findByTestId(`space-card-${teamId}`);
    expect(within(teamCard).queryByTestId(`archive-space-${teamId}`)).not.toBeInTheDocument();
  });
});
