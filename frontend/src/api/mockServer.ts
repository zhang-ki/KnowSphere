import identityFixtures from '../../../contracts/platform/fixtures/b01-b02-identity-spaces.json';
import errorFixtures from '../../../contracts/platform/fixtures/error-responses.json';
import paginationFixtures from '../../../contracts/platform/fixtures/pagination-and-empty-states.json';
import type {
  AddSpaceMemberRequest,
  CreateOrganizationRequest,
  CreateSpaceRequest,
  CurrentActorResponse,
  ErrorResponse,
  MembershipStatus,
  Organization,
  OrganizationListResponse,
  Space,
  SpaceListResponse,
  SpaceMember,
  SpaceMemberListResponse,
  SpaceRole,
  SpaceStatus,
  SpaceType,
  UpdateSpaceMemberRequest,
  UserSummary,
} from './types';

export type MockPersonaId = 'alice' | 'bob' | 'carol' | 'david' | 'expired';

export interface MockPersonaOption {
  id: MockPersonaId;
  label: string;
  description: string;
  roleSummary: string;
}

export const MOCK_PERSONA_OPTIONS: readonly MockPersonaOption[] = [
  {
    id: 'alice',
    label: '张敏 (Alice)',
    description: '个人空间 & 产品研究组 OWNER（全权限）',
    roleSummary: 'OWNER',
  },
  {
    id: 'bob',
    label: '李明 (Bob)',
    description: '产品研究组 EDITOR（不可管理成员）',
    roleSummary: 'EDITOR',
  },
  {
    id: 'carol',
    label: '陈雪 (Carol)',
    description: '外部协作空间 VIEWER（仅只读）',
    roleSummary: 'VIEWER',
  },
  {
    id: 'david',
    label: '赵宇 (David)',
    description: '外部协作空间 ADMIN（可管理非 OWNER 成员）',
    roleSummary: 'ADMIN',
  },
  {
    id: 'expired',
    label: '会话已过期 / 未认证',
    description: '模拟 401 UNAUTHENTICATED 鉴权失效状态',
    roleSummary: '401',
  },
] as const;

export interface MockFetchOptions {
  getPersona: () => MockPersonaId;
  getDelayMs?: (method: string, pathname: string) => number;
  getInjectedError?: (method: string, pathname: string) => { status: number; body: ErrorResponse } | null;
}

interface IdempotencyRecord {
  bodyDigest: string;
  status: number;
  body: unknown;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALID_SPACE_ROLES: readonly SpaceRole[] = ['OWNER', 'ADMIN', 'EDITOR', 'CONTRIBUTOR', 'VIEWER'];
const VALID_MEMBERSHIP_STATUSES: readonly MembershipStatus[] = ['ACTIVE', 'INVITED', 'REMOVED'];

const SPACE_3303_ID = '33333333-3333-4333-8333-333333333303';
const SPACE_BOB_PERSONAL_ID = '33333333-3333-4333-8333-333333333312';
const SPACE_CAROL_PERSONAL_ID = '33333333-3333-4333-8333-333333333313';
const SPACE_DAVID_PERSONAL_ID = '33333333-3333-4333-8333-333333333314';

const USER_ALICE_ID = '11111111-1111-4111-8111-111111111101';
const USER_BOB_ID = '11111111-1111-4111-8111-111111111102';
const USER_CAROL_ID = '11111111-1111-4111-8111-111111111103';
const USER_DAVID_ID = '11111111-1111-4111-8111-111111111104';
const USER_EVA_ID = '11111111-1111-4111-8111-111111111105';

const ORG_EMPTY_ID = '22222222-2222-4222-8222-222222222202';

function cloneJson<T>(value: T): T {
  return structuredClone(value);
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function makeError(
  status: number,
  code: ErrorResponse['error']['code'],
  message: string,
  requestId: string,
  details: ErrorResponse['error']['details'] = []
): { status: number; body: ErrorResponse } {
  return {
    status,
    body: {
      error: {
        code,
        message,
        requestId,
        details,
      },
    },
  };
}

function waitWithSignal(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }
  if (delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function canonicalDigest(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalDigest).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalDigest(v)}`).join(',')}}`;
}

export class MockPlatformStore {
  private users = new Map<string, UserSummary>();
  private personalSpaceByUser = new Map<string, string>();
  private organizations = new Map<string, Organization>();
  private spaces = new Map<string, Space>();
  private membersBySpace = new Map<string, SpaceMember[]>();
  private idempotency = new Map<string, IdempotencyRecord>();
  private sequence = 100;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.users.clear();
    this.personalSpaceByUser.clear();
    this.organizations.clear();
    this.spaces.clear();
    this.membersBySpace.clear();
    this.idempotency.clear();
    this.sequence = 100;

    const meFixture = cloneJson(identityFixtures.me.response) as CurrentActorResponse;
    const alice = meFixture.user;
    const bobUser: UserSummary = {
      id: USER_BOB_ID,
      externalSubject: 'oidc|bob-li',
      displayName: '李明 (Bob)',
      email: 'bob@example.org',
      status: 'ACTIVE',
    };
    const carolUser: UserSummary = {
      id: USER_CAROL_ID,
      externalSubject: 'oidc|carol-chen',
      displayName: '陈雪 (Carol)',
      email: 'carol@example.org',
      status: 'ACTIVE',
    };
    const davidUser: UserSummary = {
      id: USER_DAVID_ID,
      externalSubject: 'oidc|david-zhao',
      displayName: '赵宇 (David)',
      email: 'david@example.org',
      status: 'ACTIVE',
    };
    const evaUser: UserSummary = {
      id: USER_EVA_ID,
      externalSubject: 'oidc|eva-wu',
      displayName: '吴琳 (Eva)',
      email: 'eva@example.org',
      status: 'ACTIVE',
    };

    for (const user of [alice, bobUser, carolUser, davidUser, evaUser]) {
      this.users.set(user.id, user);
    }

    this.personalSpaceByUser.set(alice.id, meFixture.personalSpaceId);
    this.personalSpaceByUser.set(bobUser.id, SPACE_BOB_PERSONAL_ID);
    this.personalSpaceByUser.set(carolUser.id, SPACE_CAROL_PERSONAL_ID);
    this.personalSpaceByUser.set(davidUser.id, SPACE_DAVID_PERSONAL_ID);

    for (const org of meFixture.organizations) {
      this.organizations.set(org.id, org);
    }
    this.organizations.set(ORG_EMPTY_ID, {
      id: ORG_EMPTY_ID,
      name: '未来探索实验室',
      slug: 'future-lab',
      status: 'ACTIVE',
      createdAt: '2026-11-21T10:00:00Z',
      updatedAt: '2026-11-21T10:00:00Z',
    });

    for (const space of meFixture.spaces) {
      this.spaces.set(space.id, space);
    }

    // Seed personal spaces for Bob, Carol, David and a restricted team space for Carol/David RBAC demos
    const extraSpaces: Space[] = [
      {
        id: SPACE_BOB_PERSONAL_ID,
        name: '李明的个人空间',
        type: 'PERSONAL',
        ownerUserId: USER_BOB_ID,
        organizationId: null,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: '2026-11-20T08:10:00Z',
        updatedAt: '2026-11-20T08:10:00Z',
      },
      {
        id: SPACE_CAROL_PERSONAL_ID,
        name: '陈雪的个人空间',
        type: 'PERSONAL',
        ownerUserId: USER_CAROL_ID,
        organizationId: null,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: '2026-11-20T08:20:00Z',
        updatedAt: '2026-11-20T08:20:00Z',
      },
      {
        id: SPACE_DAVID_PERSONAL_ID,
        name: '赵宇的个人空间',
        type: 'PERSONAL',
        ownerUserId: USER_DAVID_ID,
        organizationId: null,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: '2026-11-20T08:30:00Z',
        updatedAt: '2026-11-20T08:30:00Z',
      },
      {
        id: SPACE_3303_ID,
        name: '跨团队只读示范空间',
        type: 'TEAM',
        ownerUserId: USER_EVA_ID,
        organizationId: '22222222-2222-4222-8222-222222222201',
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: '2026-11-21T09:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
    ];
    for (const s of extraSpaces) {
      this.spaces.set(s.id, s);
    }

    const teamMembersFixture = cloneJson(
      identityFixtures.listSpaceMembers.response
    ) as SpaceMemberListResponse;
    this.membersBySpace.set('33333333-3333-4333-8333-333333333302', teamMembersFixture.items);

    this.membersBySpace.set(meFixture.personalSpaceId, [
      {
        id: '44444444-4444-4444-8444-444444444411',
        spaceId: meFixture.personalSpaceId,
        userId: alice.id,
        displayName: alice.displayName,
        email: alice.email,
        role: 'OWNER',
        status: 'ACTIVE',
        invitedBy: null,
        createdAt: '2026-11-20T08:00:00Z',
        updatedAt: '2026-11-20T08:00:00Z',
      },
    ]);

    this.membersBySpace.set(SPACE_BOB_PERSONAL_ID, [
      {
        id: '44444444-4444-4444-8444-444444444412',
        spaceId: SPACE_BOB_PERSONAL_ID,
        userId: bobUser.id,
        displayName: bobUser.displayName,
        email: bobUser.email,
        role: 'OWNER',
        status: 'ACTIVE',
        invitedBy: null,
        createdAt: '2026-11-20T08:10:00Z',
        updatedAt: '2026-11-20T08:10:00Z',
      },
    ]);

    this.membersBySpace.set(SPACE_CAROL_PERSONAL_ID, [
      {
        id: '44444444-4444-4444-8444-444444444413',
        spaceId: SPACE_CAROL_PERSONAL_ID,
        userId: carolUser.id,
        displayName: carolUser.displayName,
        email: carolUser.email,
        role: 'OWNER',
        status: 'ACTIVE',
        invitedBy: null,
        createdAt: '2026-11-20T08:20:00Z',
        updatedAt: '2026-11-20T08:20:00Z',
      },
    ]);

    this.membersBySpace.set(SPACE_DAVID_PERSONAL_ID, [
      {
        id: '44444444-4444-4444-8444-444444444414',
        spaceId: SPACE_DAVID_PERSONAL_ID,
        userId: davidUser.id,
        displayName: davidUser.displayName,
        email: davidUser.email,
        role: 'OWNER',
        status: 'ACTIVE',
        invitedBy: null,
        createdAt: '2026-11-20T08:30:00Z',
        updatedAt: '2026-11-20T08:30:00Z',
      },
    ]);

    this.membersBySpace.set(SPACE_3303_ID, [
      {
        id: '44444444-4444-4444-8444-444444444421',
        spaceId: SPACE_3303_ID,
        userId: evaUser.id,
        displayName: evaUser.displayName,
        email: evaUser.email,
        role: 'OWNER',
        status: 'ACTIVE',
        invitedBy: null,
        createdAt: '2026-11-21T09:00:00Z',
        updatedAt: '2026-11-21T09:00:00Z',
      },
      {
        id: '44444444-4444-4444-8444-444444444422',
        spaceId: SPACE_3303_ID,
        userId: davidUser.id,
        displayName: davidUser.displayName,
        email: davidUser.email,
        role: 'ADMIN',
        status: 'ACTIVE',
        invitedBy: evaUser.id,
        createdAt: '2026-11-21T09:05:00Z',
        updatedAt: '2026-11-21T09:05:00Z',
      },
      {
        id: '44444444-4444-4444-8444-444444444423',
        spaceId: SPACE_3303_ID,
        userId: carolUser.id,
        displayName: carolUser.displayName,
        email: carolUser.email,
        role: 'VIEWER',
        status: 'ACTIVE',
        invitedBy: davidUser.id,
        createdAt: '2026-11-21T09:10:00Z',
        updatedAt: '2026-11-21T09:10:00Z',
      },
    ]);
  }

  getDirectoryUsers(): UserSummary[] {
    return Array.from(this.users.values()).map((u) => cloneJson(u));
  }

  private nextUuid(prefix: string): string {
    this.sequence += 1;
    const suffix = String(this.sequence).padStart(12, '0');
    return `${prefix}-4000-8000-${suffix}`;
  }

  private nextRequestId(): string {
    this.sequence += 1;
    return `req_mock_${String(this.sequence).padStart(6, '0')}`;
  }

  private nowIso(): string {
    return '2026-11-22T12:00:00Z';
  }

  private resolveActorUser(persona: MockPersonaId): UserSummary | null {
    switch (persona) {
      case 'alice':
        return this.users.get(USER_ALICE_ID) ?? null;
      case 'bob':
        return this.users.get(USER_BOB_ID) ?? null;
      case 'carol':
        return this.users.get(USER_CAROL_ID) ?? null;
      case 'david':
        return this.users.get(USER_DAVID_ID) ?? null;
      case 'expired':
        return null;
    }
  }

  private getActiveMembership(spaceId: string, userId: string): SpaceMember | null {
    const list = this.membersBySpace.get(spaceId) ?? [];
    return list.find((m) => m.userId === userId && m.status === 'ACTIVE') ?? null;
  }

  private getSpacesForUser(userId: string): Space[] {
    const visible: Space[] = [];
    for (const space of this.spaces.values()) {
      const membership = this.getActiveMembership(space.id, userId);
      if (membership) {
        visible.push({ ...cloneJson(space), role: membership.role });
      }
    }
    return visible;
  }

  private parsePagination(url: URL): { page: number; pageSize: number } | { error: { status: number; body: ErrorResponse } } {
    const rawPage = url.searchParams.get('page');
    const rawPageSize = url.searchParams.get('pageSize');
    const page = rawPage === null ? 1 : Number(rawPage);
    const pageSize = rawPageSize === null ? 20 : Number(rawPageSize);

    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return {
        error: {
          status: 400,
          body: cloneJson(errorFixtures.cases.invalidArgument400.response) as ErrorResponse,
        },
      };
    }
    return { page, pageSize };
  }

  private paginate<T>(items: T[], page: number, pageSize: number): { items: T[]; page: number; pageSize: number; total: number } {
    const start = (page - 1) * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      page,
      pageSize,
      total: items.length,
    };
  }

  createFetch(options: MockFetchOptions): typeof globalThis.fetch {
    return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const req = input instanceof Request ? input : new Request(input, init);
      const signal = req.signal ?? init?.signal;
      const url = new URL(req.url, 'http://localhost');
      const method = req.method.toUpperCase();
      const pathname = url.pathname;

      const delayMs = options.getDelayMs ? options.getDelayMs(method, pathname) : 0;
      await waitWithSignal(delayMs, signal);

      const injected = options.getInjectedError ? options.getInjectedError(method, pathname) : null;
      if (injected) {
        return jsonResponse(injected.status, cloneJson(injected.body));
      }

      const persona = options.getPersona();
      const actor = this.resolveActorUser(persona);
      if (!actor) {
        return jsonResponse(401, cloneJson(errorFixtures.cases.unauthenticated401.response));
      }

      const idempotencyKey = req.headers.get('Idempotency-Key');
      let parsedBody: unknown = undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        const rawText = await req.text();
        if (rawText.trim().length > 0) {
          try {
            parsedBody = JSON.parse(rawText);
          } catch {
            const err = makeError(400, 'INVALID_ARGUMENT', '请求体必须是合法 JSON', this.nextRequestId());
            return jsonResponse(err.status, err.body);
          }
        }
      }

      const result = this.dispatch({
        method,
        pathname,
        url,
        actor,
        idempotencyKey,
        body: parsedBody,
      });

      return jsonResponse(result.status, result.body);
    };
  }

  private checkIdempotency(
    actorId: string,
    method: string,
    pathname: string,
    idempotencyKey: string | null,
    body: unknown
  ): { hit: { status: number; body: unknown } } | { conflict: { status: number; body: ErrorResponse } } | { digest: string | null } {
    if (!idempotencyKey) {
      return { digest: null };
    }
    const cacheKey = `${actorId}:${method}:${pathname}:${idempotencyKey}`;
    const digest = canonicalDigest(body ?? null);
    const existing = this.idempotency.get(cacheKey);
    if (!existing) {
      return { digest };
    }
    if (existing.bodyDigest !== digest) {
      return {
        conflict: {
          status: 409,
          body: cloneJson(errorFixtures.cases.idempotencyConflict409.response) as ErrorResponse,
        },
      };
    }
    return { hit: { status: existing.status, body: cloneJson(existing.body) } };
  }

  private saveIdempotency(
    actorId: string,
    method: string,
    pathname: string,
    idempotencyKey: string | null,
    digest: string | null,
    status: number,
    body: unknown
  ): void {
    if (!idempotencyKey || !digest) {
      return;
    }
    const cacheKey = `${actorId}:${method}:${pathname}:${idempotencyKey}`;
    this.idempotency.set(cacheKey, { bodyDigest: digest, status, body: cloneJson(body) });
  }

  private dispatch(ctx: {
    method: string;
    pathname: string;
    url: URL;
    actor: UserSummary;
    idempotencyKey: string | null;
    body: unknown;
  }): { status: number; body: unknown } {
    const { method, pathname, url, actor } = ctx;

    // GET /api/v1/me
    if (method === 'GET' && pathname === '/api/v1/me') {
      const response: CurrentActorResponse = {
        user: cloneJson(actor),
        personalSpaceId: this.personalSpaceByUser.get(actor.id) ?? '',
        spaces: this.getSpacesForUser(actor.id),
        organizations: Array.from(this.organizations.values()).map((o) => cloneJson(o)),
      };
      return { status: 200, body: response };
    }

    // GET /api/v1/organizations
    if (method === 'GET' && pathname === '/api/v1/organizations') {
      const pag = this.parsePagination(url);
      if ('error' in pag) {
        return pag.error;
      }
      const orgs = Array.from(this.organizations.values()).map((o) => cloneJson(o));
      const paged: OrganizationListResponse = this.paginate(orgs, pag.page, pag.pageSize);
      return { status: 200, body: paged };
    }

    // POST /api/v1/organizations
    if (method === 'POST' && pathname === '/api/v1/organizations') {
      return this.handleCreateOrganization(ctx);
    }

    // GET /api/v1/organizations/{organizationId}
    const orgDetailMatch = pathname.match(/^\/api\/v1\/organizations\/([^/]+)$/);
    if (method === 'GET' && orgDetailMatch) {
      const orgId = orgDetailMatch[1] ?? '';
      if (!UUID_REGEX.test(orgId)) {
        return makeError(400, 'INVALID_ARGUMENT', 'organizationId 必须是有效 UUID', this.nextRequestId());
      }
      const org = this.organizations.get(orgId);
      if (!org) {
        return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
      }
      return { status: 200, body: cloneJson(org) };
    }

    // GET /api/v1/organizations/{organizationId}/spaces
    const orgSpacesMatch = pathname.match(/^\/api\/v1\/organizations\/([^/]+)\/spaces$/);
    if (method === 'GET' && orgSpacesMatch) {
      const orgId = orgSpacesMatch[1] ?? '';
      if (!UUID_REGEX.test(orgId)) {
        return makeError(400, 'INVALID_ARGUMENT', 'organizationId 必须是有效 UUID', this.nextRequestId());
      }
      if (!this.organizations.has(orgId)) {
        return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
      }
      const pag = this.parsePagination(url);
      if ('error' in pag) {
        return pag.error;
      }
      const statusFilter = url.searchParams.get('status') as SpaceStatus | null;
      if (orgId === ORG_EMPTY_ID) {
        const spacesForEmptyOrg = this.getSpacesForUser(actor.id).filter(
          (s) => s.organizationId === orgId && (!statusFilter || s.status === statusFilter)
        );
        if (spacesForEmptyOrg.length === 0 && !statusFilter && pag.page === 1 && pag.pageSize === 20) {
          return { status: 200, body: cloneJson(identityFixtures.listOrganizationSpacesEmpty.response) };
        }
      }
      const filtered = this.getSpacesForUser(actor.id).filter(
        (s) => s.organizationId === orgId && (!statusFilter || s.status === statusFilter)
      );
      const paged: SpaceListResponse = this.paginate(filtered, pag.page, pag.pageSize);
      return { status: 200, body: paged };
    }

    // GET /api/v1/spaces
    if (method === 'GET' && pathname === '/api/v1/spaces') {
      const pag = this.parsePagination(url);
      if ('error' in pag) {
        return pag.error;
      }
      const typeFilter = url.searchParams.get('type') as SpaceType | null;
      const orgFilter = url.searchParams.get('organizationId');
      const statusFilter = url.searchParams.get('status') as SpaceStatus | null;
      if (orgFilter && !UUID_REGEX.test(orgFilter)) {
        return makeError(400, 'INVALID_ARGUMENT', 'organizationId 过滤条件必须是 UUID', this.nextRequestId());
      }
      // Keep pagination fixture compatibility check for Alice page=1/2/3 & pageSize=1
      const visible = this.getSpacesForUser(actor.id).filter((s) => {
        if (typeFilter && s.type !== typeFilter) return false;
        if (orgFilter && s.organizationId !== orgFilter) return false;
        if (statusFilter && s.status !== statusFilter) return false;
        return true;
      });
      if (
        actor.id === USER_ALICE_ID &&
        !typeFilter &&
        !orgFilter &&
        !statusFilter &&
        pag.pageSize === 1 &&
        visible.length === 2
      ) {
        if (pag.page === 1) return { status: 200, body: cloneJson(paginationFixtures.paginatedSpacesPage1Of2.response) };
        if (pag.page === 2) return { status: 200, body: cloneJson(paginationFixtures.paginatedSpacesPage2Of2.response) };
        if (pag.page === 3) return { status: 200, body: cloneJson(paginationFixtures.paginatedSpacesBeyondEnd.response) };
      }
      const paged: SpaceListResponse = this.paginate(visible, pag.page, pag.pageSize);
      return { status: 200, body: paged };
    }

    // POST /api/v1/spaces
    if (method === 'POST' && pathname === '/api/v1/spaces') {
      return this.handleCreateSpace(ctx);
    }

    // GET /api/v1/spaces/{spaceId}
    const spaceDetailMatch = pathname.match(/^\/api\/v1\/spaces\/([^/]+)$/);
    if (method === 'GET' && spaceDetailMatch) {
      const spaceId = spaceDetailMatch[1] ?? '';
      return this.handleGetSpace(actor.id, spaceId);
    }

    // GET, POST /api/v1/spaces/{spaceId}/members
    const spaceMembersMatch = pathname.match(/^\/api\/v1\/spaces\/([^/]+)\/members$/);
    if (spaceMembersMatch) {
      const spaceId = spaceMembersMatch[1] ?? '';
      if (method === 'GET') {
        return this.handleListSpaceMembers(actor.id, spaceId, url);
      }
      if (method === 'POST') {
        return this.handleAddSpaceMember(ctx, spaceId);
      }
    }

    // PATCH /api/v1/spaces/{spaceId}/members/{userId}
    const patchMemberMatch = pathname.match(/^\/api\/v1\/spaces\/([^/]+)\/members\/([^/]+)$/);
    if (method === 'PATCH' && patchMemberMatch) {
      const spaceId = patchMemberMatch[1] ?? '';
      const targetUserId = patchMemberMatch[2] ?? '';
      return this.handleUpdateSpaceMember(actor.id, spaceId, targetUserId, ctx.body);
    }

    return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
  }

  private handleCreateOrganization(ctx: {
    actor: UserSummary;
    idempotencyKey: string | null;
    body: unknown;
  }): { status: number; body: unknown } {
    const idem = this.checkIdempotency(
      ctx.actor.id,
      'POST',
      '/api/v1/organizations',
      ctx.idempotencyKey,
      ctx.body
    );
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;

    const input = (ctx.body ?? {}) as Partial<CreateOrganizationRequest>;
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const slug = typeof input.slug === 'string' ? input.slug.trim() : '';
    if (name.length < 1 || name.length > 120) {
      return makeError(400, 'INVALID_ARGUMENT', '组织名称长度必须在 1 到 120 之间', this.nextRequestId(), [
        { field: 'name', reason: 'INVALID_LENGTH', code: 'ORG_NAME_INVALID', message: '请输入 1-120 字组织名称' },
      ]);
    }
    if (slug.length < 2 || slug.length > 64 || !SLUG_REGEX.test(slug)) {
      return makeError(
        400,
        'INVALID_ARGUMENT',
        '组织标识 slug 仅支持小写字母、数字和连字符（2-64 字符）',
        this.nextRequestId(),
        [{ field: 'slug', reason: 'PATTERN_MISMATCH', code: 'ORG_SLUG_INVALID', message: '示例：acme-research' }]
      );
    }

    for (const org of this.organizations.values()) {
      if (org.slug === slug) {
        return makeError(409, 'CONFLICT', `组织标识 "${slug}" 已存在`, this.nextRequestId(), [
          { field: 'slug', reason: 'ALREADY_EXISTS', code: 'ORGANIZATION_SLUG_CONFLICT', message: '请更换其他组织标识' },
        ]);
      }
    }

    const now = this.nowIso();
    const created: Organization = {
      id: this.nextUuid('22222222-2222'),
      name,
      slug,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };
    this.organizations.set(created.id, created);
    this.saveIdempotency(
      ctx.actor.id,
      'POST',
      '/api/v1/organizations',
      ctx.idempotencyKey,
      idem.digest,
      201,
      created
    );
    return { status: 201, body: cloneJson(created) };
  }

  private handleCreateSpace(ctx: {
    actor: UserSummary;
    idempotencyKey: string | null;
    body: unknown;
  }): { status: number; body: unknown } {
    const idem = this.checkIdempotency(
      ctx.actor.id,
      'POST',
      '/api/v1/spaces',
      ctx.idempotencyKey,
      ctx.body
    );
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;

    const input = (ctx.body ?? {}) as Partial<CreateSpaceRequest>;
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const type = input.type;
    const organizationId = input.organizationId ?? null;

    if (name.length < 1 || name.length > 120) {
      return makeError(400, 'INVALID_ARGUMENT', '空间名称长度必须在 1 到 120 之间', this.nextRequestId(), [
        { field: 'name', reason: 'INVALID_LENGTH', code: 'SPACE_NAME_INVALID', message: '请输入 1-120 字空间名称' },
      ]);
    }
    if (type !== 'PERSONAL' && type !== 'TEAM') {
      return makeError(400, 'INVALID_ARGUMENT', '空间类型必须是 PERSONAL 或 TEAM', this.nextRequestId());
    }
    if (type === 'TEAM') {
      if (!organizationId || !UUID_REGEX.test(organizationId)) {
        return makeError(400, 'INVALID_ARGUMENT', '团队空间必须选择所属组织 UUID', this.nextRequestId(), [
          { field: 'organizationId', reason: 'REQUIRED', code: 'ORG_ID_REQUIRED', message: '请选择所属组织' },
        ]);
      }
      if (!this.organizations.has(organizationId)) {
        return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
      }
    } else if (organizationId !== null) {
      return makeError(400, 'INVALID_ARGUMENT', '个人空间的 organizationId 必须为 null', this.nextRequestId());
    }

    const now = this.nowIso();
    const spaceId = this.nextUuid('33333333-3333');
    const created: Space = {
      id: spaceId,
      name,
      type,
      ownerUserId: ctx.actor.id,
      organizationId: type === 'TEAM' ? organizationId : null,
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };
    this.spaces.set(spaceId, created);
    this.membersBySpace.set(spaceId, [
      {
        id: this.nextUuid('44444444-4444'),
        spaceId,
        userId: ctx.actor.id,
        displayName: ctx.actor.displayName,
        email: ctx.actor.email,
        role: 'OWNER',
        status: 'ACTIVE',
        invitedBy: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    this.saveIdempotency(
      ctx.actor.id,
      'POST',
      '/api/v1/spaces',
      ctx.idempotencyKey,
      idem.digest,
      201,
      created
    );
    return { status: 201, body: cloneJson(created) };
  }

  private handleGetSpace(actorId: string, spaceId: string): { status: number; body: unknown } {
    if (!UUID_REGEX.test(spaceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'spaceId 必须是有效 UUID', this.nextRequestId());
    }
    const space = this.spaces.get(spaceId);
    if (!space) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(spaceId, actorId);
    if (!membership) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    return { status: 200, body: { ...cloneJson(space), role: membership.role } };
  }

  private handleListSpaceMembers(
    actorId: string,
    spaceId: string,
    url: URL
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(spaceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'spaceId 必须是有效 UUID', this.nextRequestId());
    }
    const space = this.spaces.get(spaceId);
    if (!space) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(spaceId, actorId);
    if (!membership) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    const pag = this.parsePagination(url);
    if ('error' in pag) {
      return pag.error;
    }
    const statusFilter = url.searchParams.get('status') as MembershipStatus | null;
    const allMembers = (this.membersBySpace.get(spaceId) ?? []).map((m) => cloneJson(m));
    const filtered = statusFilter ? allMembers.filter((m) => m.status === statusFilter) : allMembers;
    const paged: SpaceMemberListResponse = this.paginate(filtered, pag.page, pag.pageSize);
    return { status: 200, body: paged };
  }

  private handleAddSpaceMember(
    ctx: { actor: UserSummary; idempotencyKey: string | null; body: unknown },
    spaceId: string
  ): { status: number; body: unknown } {
    const pathname = `/api/v1/spaces/${spaceId}/members`;
    const idem = this.checkIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, ctx.body);
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;

    if (!UUID_REGEX.test(spaceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'spaceId 必须是有效 UUID', this.nextRequestId());
    }
    const space = this.spaces.get(spaceId);
    if (!space) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const actorMembership = this.getActiveMembership(spaceId, ctx.actor.id);
    if (!actorMembership || (actorMembership.role !== 'OWNER' && actorMembership.role !== 'ADMIN')) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (space.type === 'PERSONAL') {
      return makeError(422, 'INVALID_STATE', '个人空间不支持添加协作团队成员', this.nextRequestId());
    }

    const input = (ctx.body ?? {}) as Partial<AddSpaceMemberRequest>;
    const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
    const role = input.role;
    if (!UUID_REGEX.test(userId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'userId 必须是有效 UUID', this.nextRequestId(), [
        { field: 'userId', reason: 'INVALID_UUID', code: 'USER_ID_INVALID', message: '请输入有效用户 UUID' },
      ]);
    }
    if (!role || !VALID_SPACE_ROLES.includes(role)) {
      return makeError(400, 'INVALID_ARGUMENT', 'role 不合法', this.nextRequestId());
    }
    if (actorMembership.role === 'ADMIN' && role === 'OWNER') {
      return makeError(403, 'FORBIDDEN', 'ADMIN 不能直接授予 OWNER 角色', this.nextRequestId(), [
        { field: 'role', reason: 'INSUFFICIENT_ROLE', code: 'ADMIN_CANNOT_GRANT_OWNER', message: '仅 OWNER 可授予 OWNER 角色' },
      ]);
    }

    const targetUser = this.users.get(userId);
    if (!targetUser) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }

    const currentMembers = this.membersBySpace.get(spaceId) ?? [];
    const existing = currentMembers.find((m) => m.userId === userId);
    if (existing && existing.status === 'ACTIVE') {
      return { status: 409, body: cloneJson(errorFixtures.cases.stateConflict409.response) };
    }

    const now = this.nowIso();
    let resultMember: SpaceMember;
    if (existing) {
      existing.role = role;
      existing.status = 'ACTIVE';
      existing.invitedBy = ctx.actor.id;
      existing.updatedAt = now;
      resultMember = cloneJson(existing);
    } else {
      const created: SpaceMember = {
        id: this.nextUuid('44444444-4444'),
        spaceId,
        userId: targetUser.id,
        displayName: targetUser.displayName,
        email: targetUser.email,
        role,
        status: 'ACTIVE',
        invitedBy: ctx.actor.id,
        createdAt: now,
        updatedAt: now,
      };
      currentMembers.push(created);
      this.membersBySpace.set(spaceId, currentMembers);
      resultMember = cloneJson(created);
    }

    this.saveIdempotency(
      ctx.actor.id,
      'POST',
      pathname,
      ctx.idempotencyKey,
      idem.digest,
      201,
      resultMember
    );
    return { status: 201, body: resultMember };
  }

  private handleUpdateSpaceMember(
    actorId: string,
    spaceId: string,
    targetUserId: string,
    body: unknown
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(spaceId) || !UUID_REGEX.test(targetUserId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'spaceId 与 userId 必须是有效 UUID', this.nextRequestId());
    }
    const space = this.spaces.get(spaceId);
    if (!space) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const actorMembership = this.getActiveMembership(spaceId, actorId);
    if (!actorMembership || (actorMembership.role !== 'OWNER' && actorMembership.role !== 'ADMIN')) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }

    const currentMembers = this.membersBySpace.get(spaceId) ?? [];
    const target = currentMembers.find((m) => m.userId === targetUserId);
    if (!target) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }

    const patch = (body ?? {}) as UpdateSpaceMemberRequest;
    if (patch.role === undefined && patch.status === undefined) {
      return makeError(400, 'INVALID_ARGUMENT', '至少需要提供 role 或 status 更新字段', this.nextRequestId());
    }
    if (
      patch.role !== undefined &&
      (typeof patch.role !== 'string' || !VALID_SPACE_ROLES.includes(patch.role as SpaceRole))
    ) {
      return makeError(400, 'INVALID_ARGUMENT', 'role 不合法', this.nextRequestId(), [
        { field: 'role', reason: 'INVALID_ENUM', code: 'INVALID_SPACE_ROLE', message: '请提供合法的 SpaceRole' },
      ]);
    }
    if (
      patch.status !== undefined &&
      (typeof patch.status !== 'string' ||
        !VALID_MEMBERSHIP_STATUSES.includes(patch.status as MembershipStatus))
    ) {
      return makeError(400, 'INVALID_ARGUMENT', 'status 不合法', this.nextRequestId(), [
        {
          field: 'status',
          reason: 'INVALID_ENUM',
          code: 'INVALID_MEMBERSHIP_STATUS',
          message: '请提供合法的 MembershipStatus',
        },
      ]);
    }

    if (actorMembership.role === 'ADMIN' && (target.role === 'OWNER' || patch.role === 'OWNER')) {
      return makeError(403, 'FORBIDDEN', 'ADMIN 无权修改 OWNER 成员或授予 OWNER 角色', this.nextRequestId(), [
        { field: 'role', reason: 'INSUFFICIENT_ROLE', code: 'ADMIN_CANNOT_MODIFY_OWNER', message: '仅 OWNER 可调整 OWNER 权限' },
      ]);
    }

    const activeOwners = currentMembers.filter((m) => m.status === 'ACTIVE' && m.role === 'OWNER');
    const isDemotingSoleOwner =
      target.role === 'OWNER' &&
      target.status === 'ACTIVE' &&
      activeOwners.length <= 1 &&
      ((patch.role !== undefined && patch.role !== 'OWNER') || patch.status === 'REMOVED');
    if (isDemotingSoleOwner) {
      return makeError(422, 'INVALID_STATE', '空间必须保留至少一位活跃 OWNER', this.nextRequestId(), [
        { field: 'role', reason: 'LAST_OWNER_PROTECTED', code: 'CANNOT_REMOVE_LAST_OWNER', message: '请先转让或新增 OWNER 后再修改' },
      ]);
    }

    if (patch.role !== undefined) {
      target.role = patch.role as SpaceRole;
    }
    if (patch.status !== undefined) {
      target.status = patch.status as MembershipStatus;
    }
    target.updatedAt = this.nowIso();

    return { status: 200, body: cloneJson(target) };
  }
}
