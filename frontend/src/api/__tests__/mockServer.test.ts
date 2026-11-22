import { describe, expect, it } from 'vitest';
import { createPlatformClient } from '../client';
import { isAbortError, PlatformApiError } from '../errors';
import { type MockPersonaId, MockPlatformStore } from '../mockServer';
import { PlatformApi } from '../platformApi';

function setupMockApi(initialPersona: MockPersonaId = 'alice') {
  let persona = initialPersona;
  const store = new MockPlatformStore();
  const client = createPlatformClient({
    mode: 'mock',
    mockFetch: store.createFetch({ getPersona: () => persona }),
  });
  const api = new PlatformApi(client);
  return {
    api,
    store,
    setPersona: (next: MockPersonaId) => {
      persona = next;
    },
  };
}

describe('MockPlatformStore + PlatformApi contract behaviors', () => {
  it('handles /me, pagination boundaries, and empty org spaces matching fixtures', async () => {
    const { api } = setupMockApi('alice');

    const me = await api.getCurrentActor();
    expect(me.user.id).toBe('11111111-1111-4111-8111-111111111101');
    expect(me.spaces).toHaveLength(2);

    const page1 = await api.listSpaces({ page: 1, pageSize: 1 });
    expect(page1.total).toBe(2);
    expect(page1.items).toHaveLength(1);
    expect(page1.items[0]?.id).toBe('33333333-3333-4333-8333-333333333301');

    const page2 = await api.listSpaces({ page: 2, pageSize: 1 });
    expect(page2.items[0]?.id).toBe('33333333-3333-4333-8333-333333333302');

    const beyond = await api.listSpaces({ page: 3, pageSize: 1 });
    expect(beyond.items).toEqual([]);
    expect(beyond.total).toBe(2);

    const emptyOrgSpaces = await api.listOrganizationSpaces(
      '22222222-2222-4222-8222-222222222202'
    );
    expect(emptyOrgSpaces).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
  });

  it('enforces Idempotency-Key replay and 409 conflict on mismatched payload', async () => {
    const { api } = setupMockApi('alice');

    const first = await api.createOrganization(
      { name: '新量子实验室', slug: 'quantum-lab' },
      'idem-test-001'
    );
    const replay = await api.createOrganization(
      { name: '新量子实验室', slug: 'quantum-lab' },
      'idem-test-001'
    );
    expect(replay.id).toBe(first.id);

    await expect(
      api.createOrganization({ name: '改动名称', slug: 'quantum-lab-2' }, 'idem-test-001')
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
  });

  it('enforces 401 UNAUTHENTICATED, 403 RBAC, 409 duplicate member, and 422 sole owner protection', async () => {
    const { api, setPersona } = setupMockApi('alice');

    // Add Carol as VIEWER, update to CONTRIBUTOR, then remove
    const added = await api.addSpaceMember(
      '33333333-3333-4333-8333-333333333302',
      { userId: '11111111-1111-4111-8111-111111111103', role: 'VIEWER' },
      'idem-add-carol'
    );
    expect(added.role).toBe('VIEWER');

    // Re-adding active Carol returns 409 CONFLICT
    await expect(
      api.addSpaceMember('33333333-3333-4333-8333-333333333302', {
        userId: '11111111-1111-4111-8111-111111111103',
        role: 'EDITOR',
      })
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    const updated = await api.updateSpaceMember(
      '33333333-3333-4333-8333-333333333302',
      '11111111-1111-4111-8111-111111111103',
      { role: 'CONTRIBUTOR' }
    );
    expect(updated.role).toBe('CONTRIBUTOR');

    // Sole OWNER cannot be demoted (422)
    await expect(
      api.updateSpaceMember(
        '33333333-3333-4333-8333-333333333302',
        '11111111-1111-4111-8111-111111111101',
        { role: 'EDITOR' }
      )
    ).rejects.toMatchObject({ status: 422, code: 'INVALID_STATE' });

    // Invalid role or status enums on PATCH return 400 INVALID_ARGUMENT
    await expect(
      api.updateSpaceMember(
        '33333333-3333-4333-8333-333333333302',
        '11111111-1111-4111-8111-111111111103',
        { role: 'SUPERUSER' as never }
      )
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_ARGUMENT' });

    await expect(
      api.updateSpaceMember(
        '33333333-3333-4333-8333-333333333302',
        '11111111-1111-4111-8111-111111111103',
        { status: 'SUSPENDED' as never }
      )
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_ARGUMENT' });

    // Bob (EDITOR) gets 403 on member management
    setPersona('bob');
    await expect(
      api.updateSpaceMember(
        '33333333-3333-4333-8333-333333333302',
        '11111111-1111-4111-8111-111111111103',
        { status: 'REMOVED' }
      )
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    // Expired session returns 401
    setPersona('expired');
    try {
      await api.getCurrentActor();
      throw new Error('Expected 401');
    } catch (err) {
      expect(err).toBeInstanceOf(PlatformApiError);
      expect((err as PlatformApiError).status).toBe(401);
      expect((err as PlatformApiError).code).toBe('UNAUTHENTICATED');
    }
  });

  it('aborts in-flight requests cleanly via AbortController', async () => {
    const store = new MockPlatformStore();
    const client = createPlatformClient({
      mode: 'mock',
      mockFetch: store.createFetch({
        getPersona: () => 'alice',
        getDelayMs: () => 50,
      }),
    });
    const api = new PlatformApi(client);
    const controller = new AbortController();
    const promise = api.getSpace('33333333-3333-4333-8333-333333333301', controller.signal);
    controller.abort();

    try {
      await promise;
      throw new Error('Expected AbortError');
    } catch (err) {
      expect(isAbortError(err)).toBe(true);
    }
  });
});
