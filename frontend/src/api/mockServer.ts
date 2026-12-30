import identityFixtures from '../../../contracts/platform/fixtures/b01-b02-identity-spaces.json';
import kbResourceFixtures from '../../../contracts/platform/fixtures/b03-b04-kb-resources.json';
import errorFixtures from '../../../contracts/platform/fixtures/error-responses.json';
import paginationFixtures from '../../../contracts/platform/fixtures/pagination-and-empty-states.json';
import sessionTaskFixtures from '../../../contracts/platform/fixtures/b05-b06-sessions-tasks.json';
import sseFixtures from '../../../contracts/platform/fixtures/sse-task-events.json';
import { parseEventSeq } from './taskEvents';
import { validateResourceDisplayName } from '../utils/resourceName';
import {
  ALLOWED_UPLOAD_EXTENSIONS as SHARED_ALLOWED_UPLOAD_EXTENSIONS,
  MAX_UPLOAD_SIZE_BYTES as SHARED_MAX_UPLOAD_SIZE_BYTES,
} from '../utils/uploadConstants';
import type {
  AddSpaceMemberRequest,
  CallGraphDirection,
  CreateKnowledgeBaseRequest,
  CreateOrganizationRequest,
  CreateSessionRequest,
  CreateSpaceRequest,
  CreateTaskRequest,
  CurrentActorResponse,
  DiffDetailLevel,
  ErrorResponse,
  GitRefKind,
  KnowledgeBase,
  KnowledgeBaseListResponse,
  KnowledgeBaseStatus,
  MembershipStatus,
  Organization,
  OrganizationListResponse,
  RefreshResourceRequest,
  RegisterResourceRequest,
  ResourceCallGraphResponse,
  ResourceContextReadRequest,
  ResourceContextReadResponse,
  ResourceGrepRequest,
  ResourceGrepResponse,
  ResourceOutlineResponse,
  ResourceRefreshResponse,
  ResourceVersionDiffRequest,
  ResourceVersionDiffResponse,
  ResultReferenceItem,
  Resource,
  ResourceListResponse,
  ResourcePatchStatus,
  ResourceStatus,
  ResourceType,
  ResourceVersion,
  ResourceVersionListResponse,
  Session,
  SessionListResponse,
  SessionStatus,
  UpdateSessionRequest,
  SourceRevisionItem,
  SourceRevisionListResponse,
  Space,
  SpaceListResponse,
  SpaceMember,
  SpaceMemberListResponse,
  SpaceRole,
  SpaceStatus,
  SpaceType,
  Task,
  TaskErrorSummary,
  TaskListResponse,
  TaskResultProjection,
  TaskSseEventFrame,
  TaskStatus,
  UpdateKnowledgeBaseRequest,
  UpdateResourceRequest,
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

interface MockTaskEvent {
  seq: number;
  id: string;
  event: TaskSseEventFrame['event'];
  data: TaskSseEventFrame['data'];
}

interface IdempotencyRecord {
  bodyDigest: string;
  status: number;
  body: unknown;
}

interface ParsedMultipartUpload {
  file: File | null;
  fileName: string;
  sizeBytes: number;
  mediaType: string;
  resourceId: string | null;
  displayName: string | null;
  sourceRevision: string | null;
  fileDigestHex: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HTTP_URI_REGEX = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const CREDENTIAL_IN_URI_REGEX = /^https?:\/\/[^/\s]+:[^/\s]+@/i;

const VALID_SPACE_ROLES: readonly SpaceRole[] = ['OWNER', 'ADMIN', 'EDITOR', 'CONTRIBUTOR', 'VIEWER'];
const VALID_MEMBERSHIP_STATUSES: readonly MembershipStatus[] = ['ACTIVE', 'INVITED', 'REMOVED'];
const VALID_KB_STATUSES: readonly KnowledgeBaseStatus[] = ['ACTIVE', 'ARCHIVED'];
const VALID_RESOURCE_TYPES: readonly ResourceType[] = ['FILE', 'WEB_PAGE', 'GIT_REPOSITORY'];
const VALID_RESOURCE_STATUSES: readonly ResourceStatus[] = ['REGISTERED', 'STORED', 'ARCHIVED', 'DELETED'];
const VALID_RESOURCE_PATCH_STATUSES: readonly ResourcePatchStatus[] = ['REGISTERED', 'STORED', 'ARCHIVED'];
const VALID_GIT_REF_KINDS: readonly GitRefKind[] = ['branch', 'tag', 'commit'];

export const ALLOWED_UPLOAD_EXTENSIONS: readonly string[] = SHARED_ALLOWED_UPLOAD_EXTENSIONS;
export const MAX_UPLOAD_SIZE_BYTES = SHARED_MAX_UPLOAD_SIZE_BYTES;

const EXTENSION_MEDIA_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.html': 'text/html',
  '.zip': 'application/zip',
  '.py': 'text/x-python',
};

const SPACE_3302_ID = '33333333-3333-4333-8333-333333333302';
const SPACE_3303_ID = '33333333-3333-4333-8333-333333333303';
const SPACE_BOB_PERSONAL_ID = '33333333-3333-4333-8333-333333333312';
const SPACE_CAROL_PERSONAL_ID = '33333333-3333-4333-8333-333333333313';
const SPACE_DAVID_PERSONAL_ID = '33333333-3333-4333-8333-333333333314';

const KB_5502_EMPTY_ID = '55555555-5555-4555-8555-555555555502';
const KB_5503_ARCHIVED_ID = '55555555-5555-4555-8555-555555555503';
const KB_5504_READONLY_SPACE_ID = '55555555-5555-4555-8555-555555555504';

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

async function computeFileSha256Hex(file: File): Promise<string> {
  try {
    const buffer =
      typeof file.arrayBuffer === 'function'
        ? await file.arrayBuffer()
        : new TextEncoder().encode(file.name).buffer;
    if (typeof globalThis.crypto?.subtle?.digest === 'function') {
      const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback deterministic 64-char hex digest when running with synthetic large File objects
  }
  const seed = `${file.name}:${file.size}:${file.type}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  const part = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  return part.repeat(4).slice(0, 64);
}

function extractExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot < 0) {
    return '';
  }
  return fileName.slice(lastDot).toLowerCase();
}

export class MockPlatformStore {
  private users = new Map<string, UserSummary>();
  private personalSpaceByUser = new Map<string, string>();
  private organizations = new Map<string, Organization>();
  private spaces = new Map<string, Space>();
  private membersBySpace = new Map<string, SpaceMember[]>();
  private knowledgeBases = new Map<string, KnowledgeBase>();
  private resources = new Map<string, Resource>();
  private versionsByResource = new Map<string, ResourceVersion[]>();
  private revisionsByResource = new Map<string, SourceRevisionItem[]>();
  private idempotency = new Map<string, IdempotencyRecord>();
  private sessions = new Map<string, Session>();
  private tasks = new Map<string, Task>();
  private taskEvents = new Map<string, MockTaskEvent[]>();
  private autoAdvanceTaskIds = new Set<string>();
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
    this.knowledgeBases.clear();
    this.resources.clear();
    this.versionsByResource.clear();
    this.revisionsByResource.clear();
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
    this.membersBySpace.set(SPACE_3302_ID, teamMembersFixture.items);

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

    // Seed KnowledgeBases from b03-b04-kb-resources.json and pagination-and-empty-states.json
    const kbList = cloneJson(kbResourceFixtures.listKnowledgeBases.response) as KnowledgeBaseListResponse;
    for (const kb of kbList.items) {
      this.knowledgeBases.set(kb.id, kb);
    }

    // KB 5502: empty knowledge base referenced by pagination-and-empty-states.json (emptyResources)
    this.knowledgeBases.set(KB_5502_EMPTY_ID, {
      id: KB_5502_EMPTY_ID,
      spaceId: SPACE_3302_ID,
      name: '待整理空知识库',
      description: '用于验证空资源目录（emptyResources fixture）的新建知识库',
      status: 'ACTIVE',
      resourceCount: 0,
      createdBy: USER_ALICE_ID,
      createdAt: '2026-11-21T12:00:00Z',
      updatedAt: '2026-11-21T12:00:00Z',
    });

    // KB 5504: knowledge base in SPACE_3303_ID for Carol (VIEWER) & David (ADMIN) RBAC testing
    this.knowledgeBases.set(KB_5504_READONLY_SPACE_ID, {
      id: KB_5504_READONLY_SPACE_ID,
      spaceId: SPACE_3303_ID,
      name: '跨团队共享规范库',
      description: '供外部团队只读查阅的规范与参考资料库',
      status: 'ACTIVE',
      resourceCount: 1,
      createdBy: USER_DAVID_ID,
      createdAt: '2026-11-21T09:30:00Z',
      updatedAt: '2026-11-22T08:00:00Z',
    });

    // Seed Resources from b03-b04-kb-resources.json
    const resList = cloneJson(kbResourceFixtures.listResources.response) as ResourceListResponse;
    for (const r of resList.items) {
      this.resources.set(r.id, r);
    }

    const gitRes = cloneJson(kbResourceFixtures.registerGitRepositoryResource.response) as Resource;
    this.resources.set(gitRes.id, gitRes);

    const archivedRes = cloneJson(kbResourceFixtures.archiveResource.response) as Resource;
    this.resources.set(archivedRes.id, archivedRes);

    // Seed an active draft markdown resource (6605 before softDelete) so users/tests can exercise DELETE or PATCH
    const deletedExample = cloneJson(kbResourceFixtures.softDeleteResource.response) as Resource;
    const activeDraft6605: Resource = {
      ...deletedExample,
      status: 'STORED',
      deletedAt: null,
      latestVersion: deletedExample.latestVersion
        ? { ...deletedExample.latestVersion, status: 'STORED' }
        : null,
    };
    this.resources.set(activeDraft6605.id, activeDraft6605);

    // Seed a resource inside KB 5503 (archived KB)
    const resInArchivedKb: Resource = {
      id: '66666666-6666-4666-8666-666666666606',
      knowledgeBaseId: KB_5503_ARCHIVED_ID,
      spaceId: SPACE_3302_ID,
      type: 'WEB_PAGE',
      displayName: '2025 年度总结归档网页',
      sourceUri: 'https://example.org/archive-2025',
      sourceMetadata: {
        url: 'https://example.org/archive-2025',
        repositoryUrl: null,
        branch: null,
        revisionHint: null,
        registrationMode: 'METADATA_ONLY',
      },
      status: 'ARCHIVED',
      agentSyncStatus: 'NOT_APPLICABLE',
      latestVersion: null,
      createdBy: USER_ALICE_ID,
      createdAt: '2026-11-10T09:00:00Z',
      updatedAt: '2026-11-20T12:00:00Z',
      archivedAt: '2026-11-20T12:00:00Z',
      deletedAt: null,
    };
    this.resources.set(resInArchivedKb.id, resInArchivedKb);

    // Seed a resource inside KB 5504 (SPACE_3303_ID for Carol VIEWER / David ADMIN)
    const resInSpace3303: Resource = {
      id: '66666666-6666-4666-8666-666666666607',
      knowledgeBaseId: KB_5504_READONLY_SPACE_ID,
      spaceId: SPACE_3303_ID,
      type: 'FILE',
      displayName: '跨团队安全合规手册.pdf',
      sourceUri: null,
      sourceMetadata: null,
      status: 'STORED',
      agentSyncStatus: 'SYNC_PENDING_CONTRACT',
      latestVersion: {
        id: '77777777-7777-4777-8777-777777777707',
        resourceId: '66666666-6666-4666-8666-666666666607',
        versionNo: 1,
        fileName: '跨团队安全合规手册.pdf',
        mediaType: 'application/pdf',
        sizeBytes: 256000,
        checksumSha256: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
        sourceRevision: 'v1.0',
        status: 'STORED',
        createdBy: USER_DAVID_ID,
        createdAt: '2026-11-21T09:35:00Z',
      },
      createdBy: USER_DAVID_ID,
      createdAt: '2026-11-21T09:35:00Z',
      updatedAt: '2026-11-21T09:35:00Z',
      archivedAt: null,
      deletedAt: null,
    };
    this.resources.set(resInSpace3303.id, resInSpace3303);

    // Seed ResourceVersion lists
    const vList6601 = cloneJson(
      kbResourceFixtures.listResourceVersions.response
    ) as ResourceVersionListResponse;
    this.versionsByResource.set('66666666-6666-4666-8666-666666666601', vList6601.items);

    if (archivedRes.latestVersion) {
      this.versionsByResource.set(archivedRes.id, [cloneJson(archivedRes.latestVersion)]);
    }
    if (activeDraft6605.latestVersion) {
      this.versionsByResource.set(activeDraft6605.id, [cloneJson(activeDraft6605.latestVersion)]);
    }
    if (resInSpace3303.latestVersion) {
      this.versionsByResource.set(resInSpace3303.id, [cloneJson(resInSpace3303.latestVersion)]);
    }

    // Seed KnowledgeWeaver SourceRevision histories for demo & 5-layer diff testing
    this.revisionsByResource.set('66666666-6666-4666-8666-666666666603', [
      {
        revisionId: 'rev-git-0002',
        sourceId: 'kw-src-6603',
        sourceVersionId: null,
        originType: 'github',
        commitSha: 'e4f9a12b88c3d0194f72c3a4b5d6e7f8091a2b3c',
        treeSha: '11223344556677889900aabbccddeeff00112233',
        branch: 'main',
        tag: 'v1.2.0',
        parentCommit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
        parentRevisionId: 'rev-git-0001',
        manifestHash: 'b'.repeat(64),
        importedAt: '2026-11-22T09:15:00Z',
        revisionStatus: 'ready',
        fileCount: 18,
        isCurrent: true,
        generationIds: ['gen-kw-20261122-02'],
        metadata: { commitMessage: 'feat: add winograd fast path and update engine signature' },
      },
      {
        revisionId: 'rev-git-0001',
        sourceId: 'kw-src-6603',
        sourceVersionId: null,
        originType: 'github',
        commitSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
        treeSha: '00112233445566778899aabbccddeeff11223344',
        branch: 'main',
        tag: 'v1.1.0',
        parentCommit: null,
        parentRevisionId: null,
        manifestHash: 'a'.repeat(64),
        importedAt: '2026-11-18T08:00:00Z',
        revisionStatus: 'superseded',
        fileCount: 16,
        isCurrent: false,
        generationIds: ['gen-kw-20261118-01'],
        metadata: { commitMessage: 'chore: initial repository import' },
      },
    ]);
    this.revisionsByResource.set('66666666-6666-4666-8666-666666666601', [
      {
        revisionId: 'rev-file-6601-v2',
        sourceId: 'kw-src-6601',
        sourceVersionId: '77777777-7777-4777-8777-777777777702',
        originType: 'local',
        commitSha: null,
        treeSha: null,
        branch: null,
        tag: 'v2',
        parentCommit: null,
        parentRevisionId: 'rev-file-6601-v1',
        manifestHash: 'd'.repeat(64),
        importedAt: '2026-11-22T08:30:00Z',
        revisionStatus: 'ready',
        fileCount: 1,
        isCurrent: true,
        generationIds: ['gen-kw-file-02'],
        metadata: { fileName: '市场报告-v2.pdf' },
      },
      {
        revisionId: 'rev-file-6601-v1',
        sourceId: 'kw-src-6601',
        sourceVersionId: '77777777-7777-4777-8777-777777777701',
        originType: 'local',
        commitSha: null,
        treeSha: null,
        branch: null,
        tag: 'v1',
        parentCommit: null,
        parentRevisionId: null,
        manifestHash: 'c'.repeat(64),
        importedAt: '2026-11-20T10:00:00Z',
        revisionStatus: 'superseded',
        fileCount: 1,
        isCurrent: false,
        generationIds: ['gen-kw-file-01'],
        metadata: { fileName: '市场报告-v1.pdf' },
      },
    ]);

    this.recomputeAllKbCounts();
    this.sessions.clear();
    this.tasks.clear();
    this.taskEvents.clear();
    this.autoAdvanceTaskIds.clear();
    this.sseMaxFramesPerConnection = null;
    this.seedSessionsAndTasks();
  }

  private recomputeKbCount(kbId: string): void {
    const kb = this.knowledgeBases.get(kbId);
    if (!kb) {
      return;
    }
    let total = 0;
    let searchable = 0;
    let indexing = 0;
    let failed = 0;
    let bookmark = 0;
    let archived = 0;
    for (const r of this.resources.values()) {
      if (r.knowledgeBaseId !== kbId || r.status === 'DELETED') {
        continue;
      }
      total += 1;
      const hasPreviousSynced = Boolean(
        r.sourceMetadata?.lastSyncedAt && r.sourceMetadata?.kwSourceId
      );
      if (r.status === 'ARCHIVED') {
        archived += 1;
      } else if (r.agentSyncStatus === 'SYNCED') {
        searchable += 1;
      } else if (r.agentSyncStatus === 'SYNC_PENDING') {
        if (hasPreviousSynced) {
          searchable += 1;
        }
        indexing += 1;
      } else if (r.agentSyncStatus === 'SYNC_FAILED') {
        if (hasPreviousSynced) {
          searchable += 1;
        }
        failed += 1;
      } else if (r.agentSyncStatus === 'NOT_APPLICABLE') {
        bookmark += 1;
      }
    }
    kb.resourceCount = total;
    kb.searchableResourceCount = searchable;
    kb.indexingResourceCount = indexing;
    kb.failedResourceCount = failed;
    kb.bookmarkResourceCount = bookmark;
    kb.archivedResourceCount = archived;
  }

  private recomputeAllKbCounts(): void {
    for (const kbId of this.knowledgeBases.keys()) {
      this.recomputeKbCount(kbId);
    }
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

  private parsePagination(
    url: URL
  ): { page: number; pageSize: number } | { error: { status: number; body: ErrorResponse } } {
    const rawPage = url.searchParams.get('page');
    const rawPageSize = url.searchParams.get('pageSize');
    const page = rawPage === null ? 1 : Number(rawPage);
    const pageSize = rawPageSize === null ? 20 : Number(rawPageSize);

    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(pageSize) ||
      page < 1 ||
      pageSize < 1 ||
      pageSize > 100
    ) {
      return {
        error: {
          status: 400,
          body: cloneJson(errorFixtures.cases.invalidArgument400.response) as ErrorResponse,
        },
      };
    }
    return { page, pageSize };
  }

  private paginate<T>(
    items: T[],
    page: number,
    pageSize: number
  ): { items: T[]; page: number; pageSize: number; total: number } {
    const start = (page - 1) * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      page,
      pageSize,
      total: items.length,
    };
  }

  private async extractMultipartUpload(req: Request): Promise<ParsedMultipartUpload | null> {
    const attachedMeta = (
      req as unknown as {
        __ksMultipartUploadMeta?: {
          file: File;
          fileName: string;
          sizeBytes: number;
          mediaType: string;
          resourceId: string | null;
          displayName: string | null;
          sourceRevision: string | null;
        };
      }
    ).__ksMultipartUploadMeta;

    if (attachedMeta && attachedMeta.file) {
      const fileDigestHex = await computeFileSha256Hex(attachedMeta.file);
      return {
        file: attachedMeta.file,
        fileName: attachedMeta.fileName || attachedMeta.file.name,
        sizeBytes: attachedMeta.sizeBytes,
        mediaType: attachedMeta.mediaType || attachedMeta.file.type,
        resourceId: attachedMeta.resourceId,
        displayName: attachedMeta.displayName,
        sourceRevision: attachedMeta.sourceRevision,
        fileDigestHex,
      };
    }

    let formData: FormData | null = null;
    const contentType = req.headers.get('content-type') ?? '';
    if (contentType.toLowerCase().includes('multipart/form-data')) {
      try {
        formData = await req.formData();
      } catch {
        return null;
      }
    }
    if (!formData) {
      return null;
    }
    const rawFile = formData.get('file');
    const file = rawFile instanceof File ? rawFile : null;
    const rawResourceId = formData.get('resourceId');
    const rawDisplayName = formData.get('displayName');
    const rawSourceRevision = formData.get('sourceRevision');

    const fileDigestHex = file ? await computeFileSha256Hex(file) : '';
    return {
      file,
      fileName: file?.name ?? '',
      sizeBytes: file?.size ?? 0,
      mediaType: file?.type ?? '',
      resourceId: typeof rawResourceId === 'string' && rawResourceId.trim() ? rawResourceId.trim() : null,
      displayName: typeof rawDisplayName === 'string' && rawDisplayName.trim() ? rawDisplayName.trim() : null,
      sourceRevision:
        typeof rawSourceRevision === 'string' && rawSourceRevision.trim() ? rawSourceRevision.trim() : null,
      fileDigestHex,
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

      const sseMatch = method === 'GET' ? pathname.match(/^\/api\/v1\/tasks\/([^/]+)\/events$/) : null;
      if (sseMatch) {
        return this.handleTaskEventStream(actor.id, sseMatch[1] ?? '', req, url);
      }

      const idempotencyKey = req.headers.get('Idempotency-Key');
      const isUploadPath = /^\/api\/v1\/knowledge-bases\/[^/]+\/resources\/upload$/.test(pathname);

      let parsedBody: unknown = undefined;
      let multipartUpload: ParsedMultipartUpload | null = null;

      if (method === 'POST' && isUploadPath) {
        multipartUpload = await this.extractMultipartUpload(req);
      } else if (method !== 'GET' && method !== 'HEAD' && method !== 'DELETE') {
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
        multipartUpload,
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
  ):
    | { hit: { status: number; body: unknown } }
    | { conflict: { status: number; body: ErrorResponse } }
    | { digest: string | null } {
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
    multipartUpload: ParsedMultipartUpload | null;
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

    // GET, PATCH /api/v1/spaces/{spaceId}
    const spaceDetailMatch = pathname.match(/^\/api\/v1\/spaces\/([^/]+)$/);
    if (spaceDetailMatch) {
      const spaceId = spaceDetailMatch[1] ?? '';
      if (method === 'GET') {
        return this.handleGetSpace(actor.id, spaceId);
      }
      if (method === 'PATCH') {
        return this.handleUpdateSpace(actor.id, spaceId, ctx.body);
      }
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

    // GET, POST /api/v1/spaces/{spaceId}/knowledge-bases
    const spaceKbsMatch = pathname.match(/^\/api\/v1\/spaces\/([^/]+)\/knowledge-bases$/);
    if (spaceKbsMatch) {
      const spaceId = spaceKbsMatch[1] ?? '';
      if (method === 'GET') {
        return this.handleListKnowledgeBases(actor.id, spaceId, url);
      }
      if (method === 'POST') {
        return this.handleCreateKnowledgeBase(ctx, spaceId);
      }
    }

    // GET, PATCH /api/v1/knowledge-bases/{knowledgeBaseId}
    const kbDetailMatch = pathname.match(/^\/api\/v1\/knowledge-bases\/([^/]+)$/);
    if (kbDetailMatch) {
      const kbId = kbDetailMatch[1] ?? '';
      if (method === 'GET') {
        return this.handleGetKnowledgeBase(actor.id, kbId);
      }
      if (method === 'PATCH') {
        return this.handleUpdateKnowledgeBase(actor.id, kbId, ctx.body);
      }
    }

    // GET, POST /api/v1/knowledge-bases/{knowledgeBaseId}/resources
    const kbResourcesMatch = pathname.match(/^\/api\/v1\/knowledge-bases\/([^/]+)\/resources$/);
    if (kbResourcesMatch) {
      const kbId = kbResourcesMatch[1] ?? '';
      if (method === 'GET') {
        return this.handleListResources(actor.id, kbId, url);
      }
      if (method === 'POST') {
        return this.handleRegisterResource(ctx, kbId);
      }
    }

    const webImportMatch = pathname.match(/^\/api\/v1\/knowledge-bases\/([^/]+)\/resources\/web-import$/);
    if (method === 'POST' && webImportMatch) {
      return this.handleWebImport(ctx, webImportMatch[1]!);
    }

    // POST /api/v1/knowledge-bases/{knowledgeBaseId}/resources/upload
    const kbUploadMatch = pathname.match(/^\/api\/v1\/knowledge-bases\/([^/]+)\/resources\/upload$/);
    if (method === 'POST' && kbUploadMatch) {
      const kbId = kbUploadMatch[1] ?? '';
      return this.handleUploadFileResource(ctx, kbId);
    }

    // GET, PATCH, DELETE /api/v1/resources/{resourceId}
    const resourceDetailMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)$/);
    if (resourceDetailMatch) {
      const resourceId = resourceDetailMatch[1] ?? '';
      if (method === 'GET') {
        return this.handleGetResource(actor.id, resourceId);
      }
      if (method === 'PATCH') {
        return this.handleUpdateResource(actor.id, resourceId, ctx.body);
      }
      if (method === 'DELETE') {
        return this.handleDeleteResource(actor.id, resourceId);
      }
    }

    // GET /api/v1/resources/{resourceId}/versions
    const resourceVersionsMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/versions$/);
    if (method === 'GET' && resourceVersionsMatch) {
      const resourceId = resourceVersionsMatch[1] ?? '';
      return this.handleListResourceVersions(actor.id, resourceId, url);
    }

    // POST /api/v1/resources/{resourceId}/refresh
    const resourceRefreshMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/refresh$/);
    if (method === 'POST' && resourceRefreshMatch) {
      const resourceId = resourceRefreshMatch[1] ?? '';
      return this.handleRefreshResource(actor.id, resourceId, ctx.body);
    }

    // GET /api/v1/resources/{resourceId}/revisions
    const resourceRevisionsMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/revisions$/);
    if (method === 'GET' && resourceRevisionsMatch) {
      const resourceId = resourceRevisionsMatch[1] ?? '';
      return this.handleListResourceRevisions(actor.id, resourceId, url);
    }

    // POST /api/v1/resources/{resourceId}/diff
    const resourceDiffMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/diff$/);
    if (method === 'POST' && resourceDiffMatch) {
      const resourceId = resourceDiffMatch[1] ?? '';
      return this.handleDiffResourceVersions(actor.id, resourceId, ctx.body);
    }

    // GET /api/v1/resources/{resourceId}/outline
    const resourceOutlineMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/outline$/);
    if (method === 'GET' && resourceOutlineMatch) {
      const resourceId = resourceOutlineMatch[1] ?? '';
      return this.handleGetResourceOutline(actor.id, resourceId);
    }

    // POST /api/v1/resources/{resourceId}/context/read
    const resourceContextMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/context\/read$/);
    if (method === 'POST' && resourceContextMatch) {
      const resourceId = resourceContextMatch[1] ?? '';
      return this.handleReadResourceContext(actor.id, resourceId, ctx.body);
    }

    // POST /api/v1/resources/{resourceId}/grep
    const resourceGrepMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/grep$/);
    if (method === 'POST' && resourceGrepMatch) {
      const resourceId = resourceGrepMatch[1] ?? '';
      return this.handleGrepResourceText(actor.id, resourceId, ctx.body);
    }

    // GET /api/v1/resources/{resourceId}/call-graph
    const resourceCallGraphMatch = pathname.match(/^\/api\/v1\/resources\/([^/]+)\/call-graph$/);
    if (method === 'GET' && resourceCallGraphMatch) {
      const resourceId = resourceCallGraphMatch[1] ?? '';
      return this.handleTraceResourceCallGraph(actor.id, resourceId, url);
    }

    // Sessions & Tasks (B05 contract). Task cancel is intentionally not routed.
    if (pathname === '/api/v1/sessions') {
      if (method === 'GET') return this.handleListSessions(actor.id, url);
      if (method === 'POST') return this.handleCreateSession(ctx);
    }
    const sessionDetailMatch = pathname.match(/^\/api\/v1\/sessions\/([^/]+)$/);
    if (sessionDetailMatch) {
      const sessionId = sessionDetailMatch[1] ?? '';
      if (method === 'GET') return this.handleGetSession(actor.id, sessionId);
      if (method === 'PATCH') return this.handleUpdateSession(actor.id, sessionId, ctx.body);
    }
    const sessionTasksMatch = pathname.match(/^\/api\/v1\/sessions\/([^/]+)\/tasks$/);
    if (method === 'GET' && sessionTasksMatch) {
      return this.handleListSessionTasks(actor.id, sessionTasksMatch[1] ?? '', url);
    }
    if (pathname === '/api/v1/tasks') {
      if (method === 'GET') return this.handleListTasks(actor.id, url);
      if (method === 'POST') return this.handleCreateTask(ctx);
    }
    const taskDetailMatch = pathname.match(/^\/api\/v1\/tasks\/([^/]+)$/);
    if (method === 'GET' && taskDetailMatch) {
      return this.handleGetTask(actor.id, taskDetailMatch[1] ?? '');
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

  private handleUpdateSpace(
    actorId: string,
    spaceId: string,
    body: unknown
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
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    if (membership.role !== 'OWNER' && membership.role !== 'ADMIN') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    const raw = (body ?? {}) as Record<string, unknown>;
    const hasName = raw.name !== undefined && raw.name !== null;
    const hasStatus = raw.status !== undefined && raw.status !== null;
    if (!hasName && !hasStatus) {
      return makeError(400, 'INVALID_ARGUMENT', '至少需要提供 name 或 status 中的一项更新字段', this.nextRequestId());
    }
    let nextName = space.name;
    if (hasName) {
      const trimmed = typeof raw.name === 'string' ? raw.name.trim() : '';
      if (!trimmed || trimmed.length > 120) {
        return makeError(400, 'INVALID_ARGUMENT', '空间名称长度必须在 1 到 120 个字符之间', this.nextRequestId());
      }
      nextName = trimmed;
    }
    let nextStatus: SpaceStatus = space.status;
    if (hasStatus) {
      if (raw.status !== 'ACTIVE' && raw.status !== 'ARCHIVED') {
        return makeError(400, 'INVALID_ARGUMENT', '无效的空间状态', this.nextRequestId());
      }
      if (raw.status === 'ARCHIVED' && space.type === 'PERSONAL') {
        return makeError(422, 'INVALID_STATE', '个人空间不支持归档', this.nextRequestId());
      }
      nextStatus = raw.status;
    }
    const updated: Space = {
      ...space,
      name: nextName,
      status: nextStatus,
      updatedAt: this.nowIso(),
    };
    this.spaces.set(spaceId, updated);
    return { status: 200, body: { ...cloneJson(updated), role: membership.role } };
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

  private handleListKnowledgeBases(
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
    const rawStatus = url.searchParams.get('status');
    if (rawStatus !== null && !VALID_KB_STATUSES.includes(rawStatus as KnowledgeBaseStatus)) {
      return makeError(400, 'INVALID_ARGUMENT', 'status 过滤条件不合法', this.nextRequestId());
    }
    const statusFilter = rawStatus as KnowledgeBaseStatus | null;

    const allKbs = Array.from(this.knowledgeBases.values())
      .filter((kb) => kb.spaceId === spaceId && (!statusFilter || kb.status === statusFilter))
      .map((kb) => cloneJson(kb));

    if (
      spaceId === '33333333-3333-4333-8333-333333333301' &&
      allKbs.length === 0 &&
      !statusFilter &&
      pag.page === 1 &&
      pag.pageSize === 20
    ) {
      return { status: 200, body: cloneJson(paginationFixtures.emptyKnowledgeBases.response) };
    }

    const paged: KnowledgeBaseListResponse = this.paginate(allKbs, pag.page, pag.pageSize);
    return { status: 200, body: paged };
  }

  private handleCreateKnowledgeBase(
    ctx: { actor: UserSummary; idempotencyKey: string | null; body: unknown },
    spaceId: string
  ): { status: number; body: unknown } {
    const pathname = `/api/v1/spaces/${spaceId}/knowledge-bases`;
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
    const membership = this.getActiveMembership(spaceId, ctx.actor.id);
    if (!membership || membership.role === 'VIEWER' || membership.role === 'CONTRIBUTOR') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (space.status === 'ARCHIVED') {
      return makeError(422, 'INVALID_STATE', '已归档空间不可创建新知识库', this.nextRequestId());
    }

    const input = (ctx.body ?? {}) as Partial<CreateKnowledgeBaseRequest>;
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const description =
      input.description === undefined || input.description === null
        ? null
        : typeof input.description === 'string'
          ? input.description.trim() || null
          : null;

    if (name.length < 1 || name.length > 120) {
      return makeError(400, 'INVALID_ARGUMENT', '知识库名称长度必须在 1 到 120 之间', this.nextRequestId(), [
        { field: 'name', reason: 'INVALID_LENGTH', code: 'KB_NAME_INVALID', message: '请输入 1-120 字知识库名称' },
      ]);
    }
    if (description !== null && description.length > 2000) {
      return makeError(400, 'INVALID_ARGUMENT', '知识库说明不能超过 2000 字', this.nextRequestId(), [
        { field: 'description', reason: 'INVALID_LENGTH', code: 'KB_DESC_TOO_LONG', message: '说明最多 2000 字' },
      ]);
    }

    const now = this.nowIso();
    const created: KnowledgeBase = {
      id: this.nextUuid('55555555-5555'),
      spaceId,
      name,
      description,
      status: 'ACTIVE',
      resourceCount: 0,
      createdBy: ctx.actor.id,
      createdAt: now,
      updatedAt: now,
    };
    this.knowledgeBases.set(created.id, created);
    this.saveIdempotency(
      ctx.actor.id,
      'POST',
      pathname,
      ctx.idempotencyKey,
      idem.digest,
      201,
      created
    );
    return { status: 201, body: cloneJson(created) };
  }

  private handleGetKnowledgeBase(
    actorId: string,
    knowledgeBaseId: string
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(knowledgeBaseId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'knowledgeBaseId 必须是有效 UUID', this.nextRequestId());
    }
    const kb = this.knowledgeBases.get(knowledgeBaseId);
    if (!kb) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(kb.spaceId, actorId);
    if (!membership) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    this.recomputeKbCount(kb.id);
    return { status: 200, body: cloneJson(kb) };
  }

  private handleUpdateKnowledgeBase(
    actorId: string,
    knowledgeBaseId: string,
    body: unknown
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(knowledgeBaseId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'knowledgeBaseId 必须是有效 UUID', this.nextRequestId());
    }
    const kb = this.knowledgeBases.get(knowledgeBaseId);
    if (!kb) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(kb.spaceId, actorId);
    if (
      !membership ||
      membership.role === 'VIEWER' ||
      membership.role === 'CONTRIBUTOR'
    ) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }

    if (this.spaces.get(kb.spaceId)?.status === 'ARCHIVED') {
      return makeError(422, 'INVALID_STATE', '已归档空间不可修改知识库', this.nextRequestId());
    }
    const patch = (body ?? {}) as UpdateKnowledgeBaseRequest;
    if (
      patch.name === undefined &&
      patch.description === undefined &&
      patch.status === undefined
    ) {
      return makeError(
        400,
        'INVALID_ARGUMENT',
        '至少需要提供 name、description 或 status 更新字段',
        this.nextRequestId()
      );
    }

    if (patch.name !== undefined) {
      const trimmed = typeof patch.name === 'string' ? patch.name.trim() : '';
      if (trimmed.length < 1 || trimmed.length > 120) {
        return makeError(400, 'INVALID_ARGUMENT', '知识库名称长度必须在 1 到 120 之间', this.nextRequestId(), [
          { field: 'name', reason: 'INVALID_LENGTH', code: 'KB_NAME_INVALID', message: '请输入 1-120 字知识库名称' },
        ]);
      }
      kb.name = trimmed;
    }

    if (patch.description !== undefined) {
      if (patch.description === null) {
        kb.description = null;
      } else if (typeof patch.description === 'string') {
        if (patch.description.length > 2000) {
          return makeError(400, 'INVALID_ARGUMENT', '知识库说明不能超过 2000 字', this.nextRequestId());
        }
        kb.description = patch.description.trim() || null;
      } else {
        return makeError(400, 'INVALID_ARGUMENT', 'description 格式不合法', this.nextRequestId());
      }
    }

    if (patch.status !== undefined) {
      if (
        typeof patch.status !== 'string' ||
        !VALID_KB_STATUSES.includes(patch.status as KnowledgeBaseStatus)
      ) {
        return makeError(400, 'INVALID_ARGUMENT', 'status 枚举值不合法', this.nextRequestId(), [
          { field: 'status', reason: 'INVALID_ENUM', code: 'INVALID_KB_STATUS', message: '仅支持 ACTIVE 或 ARCHIVED' },
        ]);
      }
      kb.status = patch.status as KnowledgeBaseStatus;
    }

    kb.updatedAt = this.nowIso();
    return { status: 200, body: cloneJson(kb) };
  }

  private handleListResources(
    actorId: string,
    knowledgeBaseId: string,
    url: URL
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(knowledgeBaseId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'knowledgeBaseId 必须是有效 UUID', this.nextRequestId());
    }
    const kb = this.knowledgeBases.get(knowledgeBaseId);
    if (!kb) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(kb.spaceId, actorId);
    if (!membership) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }

    const pag = this.parsePagination(url);
    if ('error' in pag) {
      return pag.error;
    }

    const rawType = url.searchParams.get('type');
    if (rawType !== null && !VALID_RESOURCE_TYPES.includes(rawType as ResourceType)) {
      return makeError(400, 'INVALID_ARGUMENT', 'type 过滤条件不合法', this.nextRequestId());
    }
    const typeFilter = rawType as ResourceType | null;

    const rawStatus = url.searchParams.get('status');
    if (rawStatus !== null && !VALID_RESOURCE_STATUSES.includes(rawStatus as ResourceStatus)) {
      return makeError(400, 'INVALID_ARGUMENT', 'status 过滤条件不合法', this.nextRequestId());
    }
    const statusFilter = rawStatus as ResourceStatus | null;

    const rawIncludeArchived = url.searchParams.get('includeArchived');
    const includeArchived = rawIncludeArchived === 'true';

    const rawQ = url.searchParams.get('q');
    if (rawQ !== null && rawQ.length > 120) {
      return makeError(400, 'INVALID_ARGUMENT', '关键字 q 长度不能超过 120 字符', this.nextRequestId());
    }
    const qLower = rawQ ? rawQ.trim().toLowerCase() : '';

    if (
      knowledgeBaseId === KB_5502_EMPTY_ID &&
      !typeFilter &&
      !statusFilter &&
      !includeArchived &&
      !qLower &&
      pag.page === 1 &&
      pag.pageSize === 20
    ) {
      const hasAny = Array.from(this.resources.values()).some((r) => r.knowledgeBaseId === KB_5502_EMPTY_ID);
      if (!hasAny) {
        return { status: 200, body: cloneJson(paginationFixtures.emptyResources.response) };
      }
    }

    const filtered = Array.from(this.resources.values())
      .filter((r) => {
        if (r.knowledgeBaseId !== knowledgeBaseId) return false;
        if (typeFilter && r.type !== typeFilter) return false;
        if (statusFilter) {
          if (r.status !== statusFilter) return false;
        } else {
          if (r.status === 'DELETED') return false;
          if (!includeArchived && r.status === 'ARCHIVED') return false;
        }
        if (qLower && !r.displayName.toLowerCase().includes(qLower)) return false;
        return true;
      })
      .map((r) => cloneJson(r));

    const paged: ResourceListResponse = this.paginate(filtered, pag.page, pag.pageSize);
    return { status: 200, body: paged };
  }

  private handleRegisterResource(
    ctx: { actor: UserSummary; idempotencyKey: string | null; body: unknown },
    knowledgeBaseId: string
  ): { status: number; body: unknown } {
    const pathname = `/api/v1/knowledge-bases/${knowledgeBaseId}/resources`;
    const idem = this.checkIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, ctx.body);
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;

    if (!UUID_REGEX.test(knowledgeBaseId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'knowledgeBaseId 必须是有效 UUID', this.nextRequestId());
    }
    const kb = this.knowledgeBases.get(knowledgeBaseId);
    if (!kb) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(kb.spaceId, ctx.actor.id);
    if (!membership || membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (kb.status === 'ARCHIVED') {
      return { status: 422, body: cloneJson(errorFixtures.cases.invalidState422.response) };
    }

    const input = (ctx.body ?? {}) as Partial<RegisterResourceRequest>;
    const type = input.type;
    const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : '';
    const source = input.source ?? {};

    if (type !== 'WEB_PAGE' && type !== 'GIT_REPOSITORY') {
      return makeError(
        400,
        'INVALID_ARGUMENT',
        '登记资源类型仅支持 WEB_PAGE 或 GIT_REPOSITORY（文件资源请使用上传接口）',
        this.nextRequestId(),
        [{ field: 'type', reason: 'INVALID_ENUM', code: 'INVALID_REGISTER_TYPE', message: '必须是 WEB_PAGE 或 GIT_REPOSITORY' }]
      );
    }
    const displayNameErr = validateResourceDisplayName(displayName, { required: true });
    if (displayNameErr) {
      return makeError(400, 'INVALID_ARGUMENT', displayNameErr, this.nextRequestId(), [
        { field: 'displayName', reason: 'INVALID_FORMAT', code: 'INVALID_DISPLAY_NAME', message: displayNameErr },
      ]);
    }

    const now = this.nowIso();
    let created: Resource;

    if (type === 'WEB_PAGE') {
      const url = typeof source.url === 'string' ? source.url.trim() : '';
      if (!url || !HTTP_URI_REGEX.test(url)) {
        return makeError(400, 'INVALID_ARGUMENT', '网页登记必须提供合法的 HTTP/HTTPS URL', this.nextRequestId(), [
          { field: 'source.url', reason: 'INVALID_URI', code: 'WEB_URL_INVALID', message: '示例：https://example.org/doc' },
        ]);
      }
      if (CREDENTIAL_IN_URI_REGEX.test(url)) {
        return makeError(
          400,
          'INVALID_ARGUMENT',
          '严禁在资源 URL 中包含用户名、密码或访问令牌凭据',
          this.nextRequestId(),
          [{ field: 'source.url', reason: 'CREDENTIAL_FORBIDDEN', code: 'URI_CREDENTIAL_REJECTED', message: '请移除 URL 中的凭据信息' }]
        );
      }
      created = {
        id: this.nextUuid('66666666-6666'),
        knowledgeBaseId: kb.id,
        spaceId: kb.spaceId,
        type: 'WEB_PAGE',
        displayName,
        sourceUri: url,
        sourceMetadata: {
          url,
          repositoryUrl: null,
          branch: null,
          revisionHint: null,
          registrationMode: 'METADATA_ONLY',
        },
        status: 'REGISTERED',
        agentSyncStatus: 'NOT_APPLICABLE',
        latestVersion: null,
        createdBy: ctx.actor.id,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        deletedAt: null,
      };
    } else {
      const repositoryUrl = typeof source.repositoryUrl === 'string' ? source.repositoryUrl.trim() : '';
      const rawRefKind =
        typeof source.refKind === 'string' && source.refKind.trim()
          ? source.refKind.trim()
          : null;
      if (rawRefKind && !VALID_GIT_REF_KINDS.includes(rawRefKind as GitRefKind)) {
        return makeError(
          400,
          'INVALID_ARGUMENT',
          'refKind 仅支持 branch、tag 或 commit',
          this.nextRequestId()
        );
      }
      const refKind = (rawRefKind as GitRefKind | null) ?? null;
      const refName =
        typeof source.refName === 'string' && source.refName.trim()
          ? source.refName.trim()
          : null;
      const branch =
        typeof source.branch === 'string' && source.branch.trim()
          ? source.branch.trim()
          : refKind === 'branch'
            ? refName
            : null;
      const revisionHint =
        typeof source.revisionHint === 'string' && source.revisionHint.trim()
          ? source.revisionHint.trim()
          : refKind === 'tag' || refKind === 'commit'
            ? refName
            : null;
      const isPrivate = typeof source.isPrivate === 'boolean' ? source.isPrivate : null;
      if (isPrivate) {
        return makeError(400, 'INVALID_ARGUMENT', '当前仅支持导入公开 GitHub 仓库。', this.nextRequestId());
      }

      if (!repositoryUrl || !HTTP_URI_REGEX.test(repositoryUrl)) {
        return makeError(
          400,
          'INVALID_ARGUMENT',
          'Git 仓库登记必须提供合法的 HTTP/HTTPS 仓库地址',
          this.nextRequestId(),
          [
            {
              field: 'source.repositoryUrl',
              reason: 'INVALID_URI',
              code: 'GIT_REPO_URL_INVALID',
              message: '示例：https://example.org/org/repo.git',
            },
          ]
        );
      }
      if (CREDENTIAL_IN_URI_REGEX.test(repositoryUrl)) {
        return makeError(
          400,
          'INVALID_ARGUMENT',
          '严禁在 Git 仓库 URL 中包含用户名、密码或 Token 凭据',
          this.nextRequestId(),
          [
            {
              field: 'source.repositoryUrl',
              reason: 'CREDENTIAL_FORBIDDEN',
              code: 'URI_CREDENTIAL_REJECTED',
              message: '请移除 URL 内嵌凭据；私有仓库通过 KnowledgeWeaver 服务端环境 Token 鉴权',
            },
          ]
        );
      }
      if (branch && branch.length > 128) {
        return makeError(400, 'INVALID_ARGUMENT', 'branch 长度不能超过 128 字符', this.nextRequestId());
      }
      if (revisionHint && revisionHint.length > 128) {
        return makeError(400, 'INVALID_ARGUMENT', 'revisionHint 长度不能超过 128 字符', this.nextRequestId());
      }
      if (refName && refName.length > 256) {
        return makeError(400, 'INVALID_ARGUMENT', 'refName 长度不能超过 256 字符', this.nextRequestId());
      }

      const newId = this.nextUuid('66666666-6666');
      const kwSourceId = `kw-src-${newId.slice(-4)}`;
      const initialCommitSha = `${String(this.sequence).padStart(8, '0')}9abcdef0123456789abcdef012345678`;
      const effectiveRefKind: GitRefKind = refKind ?? 'branch';
      const effectiveRefName = refName ?? branch ?? revisionHint ?? 'main';
      const isKwSynced = Boolean(refKind || refName || isPrivate !== null || /github\.com/i.test(repositoryUrl));

      created = {
        id: newId,
        knowledgeBaseId: kb.id,
        spaceId: kb.spaceId,
        type: 'GIT_REPOSITORY',
        displayName,
        sourceUri: repositoryUrl,
        sourceMetadata: {
          url: null,
          repositoryUrl,
          branch: branch ?? (effectiveRefKind === 'branch' ? effectiveRefName : null),
          revisionHint,
          registrationMode: isKwSynced ? 'KW_SYNCED' : 'METADATA_ONLY',
          ...(isKwSynced
            ? {
                refKind: effectiveRefKind,
                refName: effectiveRefName,
                isPrivate: Boolean(isPrivate),
                kwSourceId,
                latestCommitSha: initialCommitSha,
                lastSyncedAt: now,
              }
            : {}),
        },
        status: 'REGISTERED',
        agentSyncStatus: isKwSynced ? 'SYNCED' : 'NOT_APPLICABLE',
        latestVersion: null,
        createdBy: ctx.actor.id,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        deletedAt: null,
      };
      this.revisionsByResource.set(newId, [
        {
          revisionId: `rev-${newId.slice(-4)}-1`,
          sourceId: kwSourceId,
          sourceVersionId: null,
          originType: 'github',
          commitSha: initialCommitSha,
          treeSha: '22334455667788990011aabbccddeeff22334455',
          branch: effectiveRefKind === 'branch' ? effectiveRefName : null,
          tag: effectiveRefKind === 'tag' ? effectiveRefName : null,
          parentCommit: null,
          parentRevisionId: null,
          manifestHash: 'e'.repeat(64),
          importedAt: now,
          revisionStatus: 'ready',
          fileCount: 12,
          isCurrent: true,
          generationIds: [`gen-${newId.slice(-4)}-1`],
          metadata: { repositoryUrl },
        },
      ]);
    }

    this.resources.set(created.id, created);
    this.recomputeKbCount(kb.id);
    this.saveIdempotency(
      ctx.actor.id,
      'POST',
      pathname,
      ctx.idempotencyKey,
      idem.digest,
      201,
      created
    );
    return { status: 201, body: cloneJson(created) };
  }

  private handleWebImport(
    ctx: { actor: UserSummary; idempotencyKey: string | null; body: unknown },
    knowledgeBaseId: string
  ): { status: number; body: unknown } {
    const pathname = `/api/v1/knowledge-bases/${knowledgeBaseId}/resources/web-import`;
    const idem = this.checkIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, ctx.body);
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;
    const kb = this.knowledgeBases.get(knowledgeBaseId);
    if (!kb) return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    const member = this.getActiveMembership(kb.spaceId, ctx.actor.id);
    if (!member || member.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (kb.status === 'ARCHIVED') return { status: 422, body: cloneJson(errorFixtures.cases.invalidState422.response) };

    const input = (ctx.body ?? {}) as { url?: string; displayName?: string; resourceId?: string };
    const now = this.nowIso();
    let resource: Resource;
    const status = input.resourceId ? 200 : 201;
    if (input.resourceId) {
      const existing = this.resources.get(input.resourceId);
      if (existing?.knowledgeBaseId !== knowledgeBaseId) {
        return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
      }
      const isBookmarkTarget =
        existing.type === 'WEB_PAGE' &&
        existing.status === 'REGISTERED' &&
        existing.sourceMetadata?.registrationMode !== 'KW_SYNCED';
      const isImportedWebTarget =
        existing.type === 'WEB_PAGE' &&
        existing.status === 'STORED' &&
        existing.sourceMetadata?.registrationMode === 'KW_SYNCED';
      if (!isBookmarkTarget && !isImportedWebTarget) {
        return { status: 422, body: cloneJson(errorFixtures.cases.invalidState422.response) };
      }
      if (isBookmarkTarget) {
        const version: ResourceVersion = {
          id: this.nextUuid('77777777-7777'),
          resourceId: existing.id,
          versionNo: 1,
          fileName: 'web-page.html',
          mediaType: 'text/html',
          sizeBytes: 64,
          checksumSha256: '2'.repeat(64),
          sourceRevision: null,
          status: 'STORED',
          createdBy: ctx.actor.id,
          createdAt: now,
        };
        existing.status = 'STORED';
        existing.agentSyncStatus = 'SYNCED';
        existing.lastSyncError = null;
        existing.latestVersion = version;
        existing.sourceMetadata = {
          ...(existing.sourceMetadata ?? {
            url: existing.sourceUri ?? null,
            repositoryUrl: null,
            branch: null,
            revisionHint: null,
          }),
          registrationMode: 'KW_SYNCED',
          kwSourceId: `kw-web-${existing.id.slice(-8)}`,
          lastSyncedAt: now,
        };
        existing.updatedAt = now;
        this.versionsByResource.set(existing.id, [version]);
        this.recomputeKbCount(kb.id);
      } else {
        if (existing.agentSyncStatus === 'SYNC_PENDING') {
          return makeError(409, 'CONFLICT', '网页正在建立索引，请等待完成后再重新导入。', this.nextRequestId());
        }
        if (existing.agentSyncStatus === 'SYNC_FAILED') {
          const versions = this.versionsByResource.get(existing.id) ?? [];
          const nextVersion: ResourceVersion = {
            id: this.nextUuid('77777777-7777'),
            resourceId: existing.id,
            versionNo: (existing.latestVersion?.versionNo ?? versions.length) + 1,
            fileName: 'web-page.html',
            mediaType: 'text/html',
            sizeBytes: 64,
            checksumSha256: '1'.repeat(64),
            sourceRevision: null,
            status: 'STORED',
            createdBy: ctx.actor.id,
            createdAt: now,
          };
          this.versionsByResource.set(existing.id, [nextVersion, ...versions]);
          existing.latestVersion = nextVersion;
          existing.agentSyncStatus = 'SYNC_PENDING';
          existing.lastSyncError = null;
          existing.updatedAt = now;
          this.recomputeKbCount(kb.id);
        }
      }
      resource = existing;
    } else {
      const url = input.url?.trim() ?? '';
      if (!HTTP_URI_REGEX.test(url) || CREDENTIAL_IN_URI_REGEX.test(url)) {
        return makeError(400, 'INVALID_ARGUMENT', '请输入公开网页的 HTTP 或 HTTPS 网址。', this.nextRequestId());
      }
      const id = this.nextUuid('66666666-6666');
      resource = {
        id, knowledgeBaseId, spaceId: kb.spaceId, type: 'WEB_PAGE',
        displayName: input.displayName?.trim() || new URL(url).hostname,
        sourceUri: url,
        sourceMetadata: {
          url, repositoryUrl: null, branch: null, revisionHint: null,
          registrationMode: 'KW_SYNCED', kwSourceId: `kw-web-${id.slice(-8)}`, lastSyncedAt: now,
        },
        status: 'STORED', agentSyncStatus: 'SYNCED', latestVersion: null,
        createdBy: ctx.actor.id, createdAt: now, updatedAt: now, archivedAt: null, deletedAt: null,
      };
      const version: ResourceVersion = {
        id: this.nextUuid('77777777-7777'), resourceId: id, versionNo: 1, fileName: 'web-page.html',
        mediaType: 'text/html', sizeBytes: 64, checksumSha256: '0'.repeat(64), sourceRevision: null,
        status: 'STORED', createdBy: ctx.actor.id, createdAt: now,
      };
      resource.latestVersion = version;
      this.versionsByResource.set(id, [version]);
      this.resources.set(id, resource);
      this.recomputeKbCount(kb.id);
    }
    this.saveIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, idem.digest, status, resource);
    return { status, body: cloneJson(resource) };
  }

  private handleUploadFileResource(
    ctx: {
      actor: UserSummary;
      idempotencyKey: string | null;
      multipartUpload: ParsedMultipartUpload | null;
    },
    knowledgeBaseId: string
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(knowledgeBaseId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'knowledgeBaseId 必须是有效 UUID', this.nextRequestId());
    }
    const kb = this.knowledgeBases.get(knowledgeBaseId);
    if (!kb) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(kb.spaceId, ctx.actor.id);
    if (!membership || membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (kb.status === 'ARCHIVED') {
      return { status: 422, body: cloneJson(errorFixtures.cases.invalidState422.response) };
    }

    const upload = ctx.multipartUpload;
    if (!upload || !upload.file) {
      return makeError(400, 'INVALID_ARGUMENT', '必须通过 multipart/form-data 提供上传文件 file', this.nextRequestId(), [
        { field: 'file', reason: 'REQUIRED', code: 'FILE_REQUIRED', message: '请选择要上传的文档文件' },
      ]);
    }

    const fileName = upload.fileName || upload.file.name;
    const sizeBytes = upload.sizeBytes;
    const pathname = `/api/v1/knowledge-bases/${knowledgeBaseId}/resources/upload`;
    const idemPayload = {
      fileName,
      sizeBytes,
      fileDigestHex: upload.fileDigestHex,
      resourceId: upload.resourceId,
      displayName: upload.displayName,
      sourceRevision: upload.sourceRevision,
    };
    const idem = this.checkIdempotency(
      ctx.actor.id,
      'POST',
      pathname,
      ctx.idempotencyKey,
      idemPayload
    );
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;

    if (sizeBytes <= 0) {
      return makeError(400, 'INVALID_ARGUMENT', '上传文件不能为空（0 字节）', this.nextRequestId(), [
        { field: 'file', reason: 'EMPTY_FILE', code: 'FILE_EMPTY', message: '请选择非空文件' },
      ]);
    }

    if (sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
      return {
        status: 413,
        body: cloneJson(errorFixtures.cases.payloadTooLarge413.response),
      };
    }

    const ext = extractExtension(fileName);
    if (!ext || !ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
      return {
        status: 415,
        body: cloneJson(errorFixtures.cases.unsupportedMediaType415.response),
      };
    }

    const mediaType = EXTENSION_MEDIA_TYPES[ext] || upload.mediaType || 'application/octet-stream';
    const now = this.nowIso();

    if (upload.resourceId) {
      if (!UUID_REGEX.test(upload.resourceId)) {
        return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
      }
      const existingRes = this.resources.get(upload.resourceId);
      if (!existingRes || existingRes.knowledgeBaseId !== kb.id) {
        return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
      }
      if (existingRes.type !== 'FILE') {
        return makeError(
          422,
          'INVALID_STATE',
          '仅 FILE 类型资源支持通过上传文件追加新版本',
          this.nextRequestId()
        );
      }
      if (existingRes.status === 'ARCHIVED' || existingRes.status === 'DELETED') {
        return { status: 422, body: cloneJson(errorFixtures.cases.invalidState422.response) };
      }

      const existingVersions = this.versionsByResource.get(existingRes.id) ?? [];
      const latestExisting = existingRes.latestVersion ?? existingVersions[0];
      if (latestExisting) {
        const formatFamily = (name: string | null | undefined): string | null => {
          if (!name) return null;
          const e = extractExtension(name);
          if (e === '.pdf') return 'pdf';
          if (e === '.docx') return 'docx';
          if (e === '.py') return 'python_repo';
          if (e === '.md' || e === '.markdown' || e === '.txt' || e === '.html') return 'markdown';
          return null;
        };
        const existingFamily = formatFamily(latestExisting.fileName);
        const incomingFamily = formatFamily(fileName);
        if (existingFamily && incomingFamily && existingFamily !== incomingFamily) {
          return makeError(
            422,
            'INVALID_STATE',
            `追加新版本必须保持与原资源兼容的文件格式（原格式组：${existingFamily}，新文件格式组：${incomingFamily}）；不同格式请作为新资源上传`,
            this.nextRequestId(),
            [
              {
                field: 'file',
                reason: 'INCOMPATIBLE_VERSION_FORMAT',
                code: 'CROSS_FORMAT_VERSION_APPEND_FORBIDDEN',
                message: '同一文件资源追加版本不支持跨格式切换，以保证历史版本连续可对比',
              },
            ]
          );
        }
      }
      const maxVersionNo = existingVersions.reduce((max, v) => Math.max(max, v.versionNo), 0);
      const nextVersion: ResourceVersion = {
        id: this.nextUuid('77777777-7777'),
        resourceId: existingRes.id,
        versionNo: maxVersionNo + 1,
        fileName,
        mediaType,
        sizeBytes,
        checksumSha256: upload.fileDigestHex,
        sourceRevision: upload.sourceRevision,
        status: 'STORED',
        createdBy: ctx.actor.id,
        createdAt: now,
      };
      this.versionsByResource.set(existingRes.id, [nextVersion, ...existingVersions]);

      existingRes.displayName = upload.displayName ?? existingRes.displayName;
      existingRes.latestVersion = cloneJson(nextVersion);
      existingRes.status = 'STORED';
      existingRes.agentSyncStatus = 'SYNC_PENDING_CONTRACT';
      existingRes.updatedAt = now;

      this.saveIdempotency(
        ctx.actor.id,
        'POST',
        pathname,
        ctx.idempotencyKey,
        idem.digest,
        201,
        existingRes
      );
      return { status: 201, body: cloneJson(existingRes) };
    }

    const resourceId = this.nextUuid('66666666-6666');
    const firstVersion: ResourceVersion = {
      id: this.nextUuid('77777777-7777'),
      resourceId,
      versionNo: 1,
      fileName,
      mediaType,
      sizeBytes,
      checksumSha256: upload.fileDigestHex,
      sourceRevision: upload.sourceRevision,
      status: 'STORED',
      createdBy: ctx.actor.id,
      createdAt: now,
    };
    this.versionsByResource.set(resourceId, [firstVersion]);

    const createdRes: Resource = {
      id: resourceId,
      knowledgeBaseId: kb.id,
      spaceId: kb.spaceId,
      type: 'FILE',
      displayName: upload.displayName ?? fileName,
      sourceUri: null,
      sourceMetadata: null,
      status: 'STORED',
      agentSyncStatus: 'SYNC_PENDING_CONTRACT',
      latestVersion: cloneJson(firstVersion),
      createdBy: ctx.actor.id,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    };

    this.resources.set(createdRes.id, createdRes);
    this.recomputeKbCount(kb.id);
    this.saveIdempotency(
      ctx.actor.id,
      'POST',
      pathname,
      ctx.idempotencyKey,
      idem.digest,
      201,
      createdRes
    );
    return { status: 201, body: cloneJson(createdRes) };
  }

  private handleGetResource(
    actorId: string,
    resourceId: string
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(resourceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
    }
    const res = this.resources.get(resourceId);
    if (!res) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(res.spaceId, actorId);
    if (!membership) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    return { status: 200, body: cloneJson(res) };
  }

  private handleUpdateResource(
    actorId: string,
    resourceId: string,
    body: unknown
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(resourceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
    }
    const res = this.resources.get(resourceId);
    if (!res) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(res.spaceId, actorId);
    if (!membership || membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (res.status === 'DELETED') {
      return { status: 422, body: cloneJson(errorFixtures.cases.invalidState422.response) };
    }

    const patch = (body ?? {}) as UpdateResourceRequest;
    if (patch.displayName === undefined && patch.status === undefined) {
      return makeError(
        400,
        'INVALID_ARGUMENT',
        '至少需要提供 displayName 或 status 更新字段',
        this.nextRequestId()
      );
    }

    if (patch.displayName !== undefined) {
      const trimmed = typeof patch.displayName === 'string' ? patch.displayName.trim() : '';
      const displayNameErr = validateResourceDisplayName(trimmed, { required: true });
      if (displayNameErr) {
        return makeError(400, 'INVALID_ARGUMENT', displayNameErr, this.nextRequestId(), [
          { field: 'displayName', reason: 'INVALID_FORMAT', code: 'INVALID_DISPLAY_NAME', message: displayNameErr },
        ]);
      }
      res.displayName = trimmed;
    }

    const now = this.nowIso();
    if (patch.status !== undefined) {
      if (
        typeof patch.status !== 'string' ||
        !VALID_RESOURCE_PATCH_STATUSES.includes(patch.status as ResourcePatchStatus)
      ) {
        return makeError(400, 'INVALID_ARGUMENT', 'status 枚举值不合法', this.nextRequestId());
      }
      if (patch.status === 'ARCHIVED') {
        res.status = 'ARCHIVED';
        res.archivedAt = now;
      } else {
        // Restore active state appropriate for the resource type
        res.status = res.latestVersion ? 'STORED' : 'REGISTERED';
        res.archivedAt = null;
      }
    }

    res.updatedAt = now;
    this.recomputeKbCount(res.knowledgeBaseId);
    return { status: 200, body: cloneJson(res) };
  }

  private handleDeleteResource(
    actorId: string,
    resourceId: string
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(resourceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
    }
    const res = this.resources.get(resourceId);
    if (!res) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(res.spaceId, actorId);
    if (!membership || membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (res.status === 'DELETED') {
      return { status: 200, body: cloneJson(res) };
    }

    const now = this.nowIso();
    res.status = 'DELETED';
    res.deletedAt = now;
    res.updatedAt = now;
    if (res.latestVersion) {
      res.latestVersion.status = 'DELETED';
    }
    const versions = this.versionsByResource.get(res.id) ?? [];
    for (const v of versions) {
      v.status = 'DELETED';
    }
    this.recomputeKbCount(res.knowledgeBaseId);
    return { status: 200, body: cloneJson(res) };
  }

  private handleListResourceVersions(
    actorId: string,
    resourceId: string,
    url: URL
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(resourceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
    }
    const res = this.resources.get(resourceId);
    if (!res) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(res.spaceId, actorId);
    if (!membership) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }

    const pag = this.parsePagination(url);
    if ('error' in pag) {
      return pag.error;
    }

    const versions = (this.versionsByResource.get(resourceId) ?? []).map((v) => cloneJson(v));
    const paged: ResourceVersionListResponse = this.paginate(versions, pag.page, pag.pageSize);
    return { status: 200, body: paged };
  }

  private handleRefreshResource(
    actorId: string,
    resourceId: string,
    rawBody: unknown
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(resourceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
    }
    const res = this.resources.get(resourceId);
    if (!res) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(res.spaceId, actorId);
    if (!membership) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    if (membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (res.status === 'DELETED' || res.status === 'ARCHIVED') {
      return makeError(
        422,
        'INVALID_STATE',
        '仅活跃状态的资源支持一键刷新或补同步',
        this.nextRequestId()
      );
    }
    if (res.type === 'FILE') {
      if (res.status !== 'STORED' || !res.latestVersion) {
        return makeError(422, 'INVALID_STATE', '当前文件资源缺少可同步版本', this.nextRequestId());
      }
      const now = this.nowIso();
      res.agentSyncStatus = 'SYNCED';
      res.lastSyncError = null;
      res.updatedAt = now;
      this.recomputeKbCount(res.knowledgeBaseId);
      const response: ResourceRefreshResponse = {
        resourceId: res.id,
        kwSourceId: res.sourceMetadata?.kwSourceId ?? `kw-file-${res.id.slice(-4)}`,
        syncStatus: 'SYNCED',
        changed: true,
        previousCommitSha: null,
        commitSha: null,
        treeSha: null,
        branch: null,
        tag: null,
        jobId: null,
        jobState: 'succeeded',
        syncedAt: now,
      };
      return { status: 202, body: response };
    }
    if (res.type !== 'GIT_REPOSITORY') {
      return makeError(
        422,
        'INVALID_STATE',
        '仅活跃状态的 GIT_REPOSITORY 或 FILE 资源支持一键刷新同步',
        this.nextRequestId()
      );
    }

    const body = (rawBody ?? {}) as Partial<RefreshResourceRequest>;
    const refKind: GitRefKind =
      body.refKind && VALID_GIT_REF_KINDS.includes(body.refKind)
        ? body.refKind
        : res.sourceMetadata?.refKind ?? 'branch';
    const refName =
      typeof body.refName === 'string' && body.refName.trim()
        ? body.refName.trim()
        : res.sourceMetadata?.refName ?? res.sourceMetadata?.branch ?? 'main';

    const existing = this.revisionsByResource.get(resourceId) ?? [];
    const previous = existing[0] ?? null;
    const kwSourceId =
      res.sourceMetadata?.kwSourceId ?? previous?.sourceId ?? `kw-src-${resourceId.slice(-4)}`;
    const now = this.nowIso();
    this.sequence += 1;
    const nextCommitSha = `f${String(this.sequence).padStart(7, '0')}c9d8e7f6a5b4c3d2e1f09876543210ab`;
    const nextRevisionId = `rev-${resourceId.slice(-4)}-${existing.length + 1}`;
    const branch = refKind === 'branch' ? refName : previous?.branch ?? null;
    const tag = refKind === 'tag' ? refName : null;

    for (const rev of existing) {
      rev.isCurrent = false;
      if (rev.revisionStatus === 'ready') {
        rev.revisionStatus = 'superseded';
      }
    }

    const newRevision: SourceRevisionItem = {
      revisionId: nextRevisionId,
      sourceId: kwSourceId,
      sourceVersionId: null,
      originType: 'github',
      commitSha: nextCommitSha,
      treeSha: `3344556677889900aabbccddeeff${String(this.sequence).padStart(12, '0')}`,
      branch,
      tag,
      parentCommit: previous?.commitSha ?? null,
      parentRevisionId: previous?.revisionId ?? null,
      manifestHash: 'f'.repeat(64),
      importedAt: now,
      revisionStatus: 'ready',
      fileCount: (previous?.fileCount ?? 12) + 1,
      isCurrent: true,
      generationIds: [`gen-kw-${this.sequence}`],
      metadata: { triggeredBy: actorId },
    };
    this.revisionsByResource.set(resourceId, [newRevision, ...existing]);

    res.agentSyncStatus = 'SYNCED';
    res.updatedAt = now;
    if (res.sourceMetadata) {
      res.sourceMetadata = {
        ...res.sourceMetadata,
        registrationMode: 'KW_SYNCED',
        refKind,
        refName,
        branch: branch ?? res.sourceMetadata.branch,
        kwSourceId,
        latestCommitSha: nextCommitSha,
        lastSyncedAt: now,
      };
    }

    const response: ResourceRefreshResponse = {
      resourceId: res.id,
      kwSourceId,
      syncStatus: 'SYNCED',
      changed: true,
      previousCommitSha: previous?.commitSha ?? null,
      commitSha: nextCommitSha,
      treeSha: newRevision.treeSha,
      branch,
      tag,
      jobId: `job-refresh-${this.sequence}`,
      jobState: 'succeeded',
      syncedAt: now,
    };
    return { status: 202, body: response };
  }

  private handleListResourceRevisions(
    actorId: string,
    resourceId: string,
    url: URL
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(resourceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
    }
    const res = this.resources.get(resourceId);
    if (!res) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(res.spaceId, actorId);
    if (!membership) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }

    const branchFilter = url.searchParams.get('branch')?.trim() || null;
    const commitPrefix = url.searchParams.get('commitPrefix')?.trim().toLowerCase() || null;
    const sinceRaw = url.searchParams.get('since')?.trim() || null;
    const untilRaw = url.searchParams.get('until')?.trim() || null;
    const rawOffset = Number(url.searchParams.get('offset') ?? '0');
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawLimit = Number(url.searchParams.get('limit') ?? '50');
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;

    const sinceMs = sinceRaw
      ? Date.parse(sinceRaw.length === 10 ? `${sinceRaw}T00:00:00.000Z` : sinceRaw)
      : Number.NaN;
    const untilMs = untilRaw
      ? Date.parse(untilRaw.length === 10 ? `${untilRaw}T23:59:59.999Z` : untilRaw)
      : Number.NaN;

    const allRevs = this.revisionsByResource.get(resourceId) ?? [];
    const current = allRevs.find((r) => r.isCurrent) ?? allRevs[0] ?? null;
    const filtered = allRevs.filter((rev) => {
      if (branchFilter && rev.branch !== branchFilter) return false;
      if (commitPrefix && !(rev.commitSha ?? '').toLowerCase().startsWith(commitPrefix)) return false;
      const revMs = Date.parse(rev.importedAt);
      if (Number.isFinite(sinceMs) && Number.isFinite(revMs) && revMs < sinceMs) return false;
      if (Number.isFinite(untilMs) && Number.isFinite(revMs) && revMs > untilMs) return false;
      return true;
    });
    const pageItems = filtered.slice(offset, offset + limit).map((r) => cloneJson(r));
    const hasMore = offset + pageItems.length < filtered.length;
    const kwSourceId =
      res.sourceMetadata?.kwSourceId ?? current?.sourceId ?? `kw-src-${resourceId.slice(-4)}`;

    const response: SourceRevisionListResponse = {
      resourceId: res.id,
      kwSourceId,
      sourceName: res.displayName,
      totalRevisions: filtered.length,
      offset,
      limit,
      hasMore,
      nextOffset: hasMore ? offset + pageItems.length : null,
      currentRevisionId: current?.revisionId ?? null,
      revisions: pageItems,
    };
    return { status: 200, body: response };
  }

  private handleDiffResourceVersions(
    actorId: string,
    resourceId: string,
    rawBody: unknown
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(resourceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'resourceId 必须是有效 UUID', this.nextRequestId());
    }
    const res = this.resources.get(resourceId);
    if (!res) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(res.spaceId, actorId);
    if (!membership) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }

    const revisions = this.revisionsByResource.get(resourceId) ?? [];
    if (revisions.length === 0) {
      return makeError(404, 'NOT_FOUND', '该资源暂无可对比的修订记录', this.nextRequestId());
    }

    const body = (rawBody ?? {}) as Partial<ResourceVersionDiffRequest>;
    const toRev =
      (body.toRevisionId ? revisions.find((r) => r.revisionId === body.toRevisionId) : null) ??
      revisions[0]!;
    const fromRev =
      (body.fromRevisionId ? revisions.find((r) => r.revisionId === body.fromRevisionId) : null) ??
      revisions[1] ??
      revisions[0]!;
    const detailLevel: DiffDetailLevel =
      body.detailLevel === 'summary' || body.detailLevel === 'full' ? body.detailLevel : 'standard';
    const pathFilter = body.path?.trim().toLowerCase() || null;
    const includeImpact = body.includeImpact !== false;
    const useLlmSummary = Boolean(body.useLlmSummary);

    const kwSourceId = res.sourceMetadata?.kwSourceId ?? toRev.sourceId;

    const allFileDiffs: ResourceVersionDiffResponse['fileDiffs'] = [
      {
        path: 'src/engine/conv.py',
        previousPath: null,
        changeType: 'modified',
        linesAdded: 18,
        linesRemoved: 5,
        fromDocumentId: 'doc-old-1',
        toDocumentId: 'doc-new-1',
        fromEvidenceIds: ['ev-hist-001'],
        toEvidenceIds: ['ev-curr-001'],
      },
      {
        path: 'src/engine/winograd.py',
        previousPath: null,
        changeType: 'added',
        linesAdded: 42,
        linesRemoved: 0,
        fromDocumentId: null,
        toDocumentId: 'doc-new-2',
        fromEvidenceIds: [],
        toEvidenceIds: ['ev-curr-002'],
      },
    ];
    const filteredFiles = pathFilter
      ? allFileDiffs.filter((f) => f.path.toLowerCase().includes(pathFilter))
      : allFileDiffs;

    const allHunks: ResourceVersionDiffResponse['textHunks'] =
      detailLevel === 'summary'
        ? []
        : [
            {
              path: 'src/engine/conv.py',
              previousPath: null,
              oldStart: 24,
              oldCount: 5,
              newStart: 24,
              newCount: 9,
              lines: [
                ' class Conv2d:',
                '-    def forward(self, x):',
                '-        return self._direct_conv(x)',
                '+    def forward(self, x, use_winograd: bool = True):',
                '+        if use_winograd and can_use_winograd(x):',
                '+            return winograd_conv2d(x, self.weight)',
                '+        return self._direct_conv(x)',
              ],
              fromEvidenceId: 'ev-hist-001',
              toEvidenceId: 'ev-curr-001',
            },
          ].filter((h) => !pathFilter || h.path.toLowerCase().includes(pathFilter));

    const allCodeChanges: ResourceVersionDiffResponse['codeChanges'] = [
      {
        path: 'src/engine/conv.py',
        symbolKind: 'method',
        symbolName: 'Conv2d.forward',
        changeType: 'modified',
        detail: '新增可选参数 use_winograd 并增加 Winograd 快速路径分支',
        oldSignature: 'def Conv2d.forward(self, x)',
        newSignature: 'def Conv2d.forward(self, x, use_winograd: bool = True)',
        oldLineStart: 25,
        oldLineEnd: 27,
        newLineStart: 25,
        newLineEnd: 31,
        fromEvidenceId: 'ev-hist-001',
        toEvidenceId: 'ev-curr-001',
      },
      {
        path: 'src/engine/winograd.py',
        symbolKind: 'function',
        symbolName: 'winograd_conv2d',
        changeType: 'added',
        detail: '新增 Winograd 3x3 卷积实现函数',
        oldSignature: null,
        newSignature: 'def winograd_conv2d(x, weight)',
        oldLineStart: null,
        oldLineEnd: null,
        newLineStart: 10,
        newLineEnd: 38,
        fromEvidenceId: null,
        toEvidenceId: 'ev-curr-002',
      },
    ];
    const codeChanges = pathFilter
      ? allCodeChanges.filter((c) => c.path.toLowerCase().includes(pathFilter))
      : allCodeChanges;

    const allCallChanges: ResourceVersionDiffResponse['callChanges'] = [
      {
        path: 'src/engine/conv.py',
        caller: 'Conv2d.forward',
        callee: 'winograd.winograd_conv2d',
        changeType: 'added',
        previousCallee: null,
        fromEvidenceId: null,
        toEvidenceId: 'ev-curr-001',
      },
    ];
    const callChanges = pathFilter
      ? allCallChanges.filter((c) => c.path.toLowerCase().includes(pathFilter))
      : allCallChanges;

    const response: ResourceVersionDiffResponse = {
      resourceId: res.id,
      kwSourceId,
      sourceName: res.displayName,
      fromRevisionId: fromRev.revisionId,
      toRevisionId: toRev.revisionId,
      fromCommitSha: fromRev.commitSha ?? null,
      toCommitSha: toRev.commitSha ?? null,
      detailLevel,
      fileCountBefore: fromRev.fileCount,
      fileCountAfter: toRev.fileCount,
      filesAdded: filteredFiles.filter((f) => f.changeType === 'added').length,
      filesDeleted: filteredFiles.filter((f) => f.changeType === 'deleted').length,
      filesModified: filteredFiles.filter((f) => f.changeType === 'modified').length,
      filesRenamed: filteredFiles.filter((f) => f.changeType === 'renamed').length,
      fileDiffs: filteredFiles,
      textHunks: allHunks,
      codeChanges,
      callChanges,
      semanticSummary: {
        functionalChanges: ['Conv2d.forward 引入可选 Winograd 卷积加速路径'],
        structuralChanges: ['新增 src/engine/winograd.py 模块与 winograd_conv2d 函数'],
        dependencyChanges: ['src/engine/conv.py 新增对 winograd.winograd_conv2d 的调用'],
        compatibilityRisks: ['use_winograd 默认值为 True，历史调用方行为保持向后兼容但需留意浮点精度容差'],
        narrative: useLlmSummary
          ? '[LLM 语义总结] 本次修订在保持 Conv2d.forward 接口向后兼容的前提下，引入 Winograd 卷积加速模块，共影响 2 个核心模块与 1 处上游推理调用链。'
          : '本次修订修改 1 个文件、新增 1 个文件；更新 Conv2d.forward 签名并新增 winograd_conv2d 调用路径。',
        llmGenerated: useLlmSummary,
      },
      impactAnalysis: includeImpact
        ? {
            sourceId: kwSourceId,
            fromRevisionId: fromRev.revisionId,
            toRevisionId: toRev.revisionId,
            changedSymbols: ['Conv2d.forward', 'winograd_conv2d'],
            directCallers: [
              {
                caller: 'ResNetBlock.forward',
                callee: 'Conv2d.forward',
                direction: 'caller',
                depth: 1,
                path: 'src/models/resnet.py',
                lineStart: 42,
                lineEnd: 42,
                evidenceId: 'ev-curr-003',
              },
            ],
            affectedModules: ['src/engine/conv.py', 'src/engine/winograd.py', 'src/models/resnet.py'],
            addedDependencies: ['Conv2d.forward->winograd.winograd_conv2d'],
            removedDependencies: [],
            summary:
              '共识别 2 个变更符号、1 条上游调用边与 3 个受影响模块；新增依赖 1 项，无移除依赖。',
            evidenceIds: ['ev-hist-001', 'ev-curr-001', 'ev-curr-002', 'ev-curr-003'],
          }
        : null,
      evidenceIds: ['ev-hist-001', 'ev-curr-001', 'ev-curr-002'],
    };
    return { status: 200, body: response };
  }

  private handleGetResourceOutline(
    actorId: string,
    resourceId: string
  ): { status: number; body: unknown } {
    const res = this.resources.get(resourceId);
    if (!res || !this.getActiveMembership(res.spaceId, actorId)) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const kwSourceId = res.sourceMetadata?.kwSourceId ?? `kw-src-${resourceId.slice(-4)}`;
    const response: ResourceOutlineResponse = {
      resourceId: res.id,
      kwSourceId,
      totalDocuments: 1,
      documents: [
        {
          sourceId: kwSourceId,
          sourceName: res.displayName,
          sourceKind: res.type === 'GIT_REPOSITORY' ? 'python_repo' : 'markdown',
          documentId: 'doc-new-1',
          relativePath: res.type === 'GIT_REPOSITORY' ? 'src/engine/conv.py' : res.displayName,
          pageCount: null,
          lineCount: 64,
          entries: [
            {
              structureId: 'struct-1',
              kind: 'class',
              title: 'Conv2d',
              level: 1,
              qualname: 'Conv2d',
              page: null,
              lineStart: 24,
              lineEnd: 60,
              evidenceId: 'ev-curr-001',
            },
          ],
        },
      ],
    };
    return { status: 200, body: response };
  }

  private handleReadResourceContext(
    actorId: string,
    resourceId: string,
    rawBody: unknown
  ): { status: number; body: unknown } {
    const res = this.resources.get(resourceId);
    if (!res || !this.getActiveMembership(res.spaceId, actorId)) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const body = (rawBody ?? {}) as Partial<ResourceContextReadRequest>;
    const kwSourceId = res.sourceMetadata?.kwSourceId ?? `kw-src-${resourceId.slice(-4)}`;
    const response: ResourceContextReadResponse = {
      resourceId: res.id,
      kwSourceId,
      mode: body.mode ?? 'surrounding',
      sourceId: kwSourceId,
      sourceName: res.displayName,
      relativePath: body.path ?? 'src/engine/conv.py',
      anchorEvidenceId: body.evidenceId ?? null,
      truncated: false,
      passages: [
        {
          chunkId: 'chk-1',
          evidenceId: body.evidenceId ?? 'ev-curr-001',
          sourceId: kwSourceId,
          sourceName: res.displayName,
          relativePath: body.path ?? 'src/engine/conv.py',
          isParent: true,
          locator: { path: body.path ?? 'src/engine/conv.py', line_start: 24, line_end: 34 },
          text: 'def forward(self, x, use_winograd: bool = True):\n    return winograd_conv2d(x, self.weight)',
        },
      ],
    };
    return { status: 200, body: response };
  }

  private handleGrepResourceText(
    actorId: string,
    resourceId: string,
    rawBody: unknown
  ): { status: number; body: unknown } {
    const res = this.resources.get(resourceId);
    if (!res || !this.getActiveMembership(res.spaceId, actorId)) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const body = (rawBody ?? {}) as Partial<ResourceGrepRequest>;
    const pattern = typeof body.pattern === 'string' ? body.pattern : '';
    const kwSourceId = res.sourceMetadata?.kwSourceId ?? `kw-src-${resourceId.slice(-4)}`;
    const response: ResourceGrepResponse = {
      resourceId: res.id,
      kwSourceId,
      pattern,
      regex: Boolean(body.regex),
      caseSensitive: body.caseSensitive !== false,
      totalMatches: pattern ? 1 : 0,
      truncated: false,
      matches: pattern
        ? [
            {
              sourceId: kwSourceId,
              sourceName: res.displayName,
              documentId: 'doc-new-1',
              relativePath: 'src/engine/conv.py',
              revisionId: body.revisionId ?? 'rev-git-0002',
              lineNumber: 26,
              columnStart: 12,
              columnEnd: 12 + pattern.length,
              lineText: `        if ${pattern}:`,
              contextBefore: ['    def forward(self, x, use_winograd: bool = True):'],
              contextAfter: ['            return winograd_conv2d(x, self.weight)'],
              evidenceId: 'ev-curr-001',
              locator: { path: 'src/engine/conv.py', line_start: 26, line_end: 26 },
            },
          ]
        : [],
    };
    return { status: 200, body: response };
  }

  private handleTraceResourceCallGraph(
    actorId: string,
    resourceId: string,
    url: URL
  ): { status: number; body: unknown } {
    const res = this.resources.get(resourceId);
    if (!res || !this.getActiveMembership(res.spaceId, actorId)) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const symbol = url.searchParams.get('symbol')?.trim() || '';
    if (!symbol) {
      return makeError(400, 'INVALID_ARGUMENT', 'symbol 参数必填', this.nextRequestId());
    }
    const direction = (url.searchParams.get('direction') || 'both') as CallGraphDirection;
    const kwSourceId = res.sourceMetadata?.kwSourceId ?? `kw-src-${resourceId.slice(-4)}`;
    const response: ResourceCallGraphResponse = {
      resourceId: res.id,
      kwSourceId,
      symbol,
      resolvedSymbols: [symbol],
      sourceId: kwSourceId,
      revisionId: url.searchParams.get('revisionId') ?? 'rev-git-0002',
      direction,
      maxDepth: Number(url.searchParams.get('maxDepth') ?? '2') || 2,
      callers: [
        {
          caller: 'ResNetBlock.forward',
          callee: symbol,
          direction: 'caller',
          depth: 1,
          path: 'src/models/resnet.py',
          lineStart: 42,
          lineEnd: 42,
          evidenceId: 'ev-curr-003',
        },
      ],
      callees: [
        {
          caller: symbol,
          callee: 'winograd.winograd_conv2d',
          direction: 'callee',
          depth: 1,
          path: 'src/engine/conv.py',
          lineStart: 27,
          lineEnd: 27,
          evidenceId: 'ev-curr-001',
        },
      ],
      affectedModules: ['src/engine/conv.py', 'src/models/resnet.py'],
      evidenceIds: ['ev-curr-001', 'ev-curr-003'],
    };
    return { status: 200, body: response };
  }

  // ---------------------------------------------------------------------------
  // B06: Sessions, Tasks, ResultReferences and SSE (deterministic FakeAgent mock)
  // ---------------------------------------------------------------------------

  /** Test hook: when set, each SSE connection is closed after this many frames. */
  sseMaxFramesPerConnection: number | null = null;

  private seedSessionsAndTasks(): void {
    const session = cloneJson(sessionTaskFixtures.listSessions.response.items[0]) as Session;
    this.sessions.set(session.id, session);

    const succeeded = cloneJson(sessionTaskFixtures.getTaskSucceededFakeAgent.response) as Task;
    const failed = cloneJson(sessionTaskFixtures.getTaskFailed.response) as Task;
    const running = cloneJson(sessionTaskFixtures.listSessionTasks.response.items[0]) as Task;

    this.tasks.set(succeeded.id, succeeded);
    this.tasks.set(failed.id, failed);
    this.tasks.set(running.id, running);

    const toEvents = (frames: unknown[]): MockTaskEvent[] =>
      (frames as TaskSseEventFrame[]).map((f) => ({
        seq: parseEventSeq(f.id) ?? 0,
        id: f.id,
        event: f.event,
        data: cloneJson(f.data),
      }));
    this.taskEvents.set(succeeded.id, toEvents(sseFixtures.normalLifecycleSequence.frames));
    this.taskEvents.set(failed.id, toEvents(sseFixtures.failureLifecycleSequence.frames));

    this.taskEvents.set(running.id, []);
    this.appendTaskEvent(running.id, 'task.snapshot', {
      taskId: running.id,
      status: 'QUEUED',
      executionMode: running.executionMode,
      latestEventId: 'evt_0001',
      result: null,
      error: null,
      occurredAt: running.createdAt,
    });
    this.appendTaskEvent(running.id, 'task.status', {
      taskId: running.id,
      status: 'DISPATCHED',
      previousStatus: 'QUEUED',
      executionMode: running.executionMode,
      occurredAt: running.createdAt,
    });
    this.appendTaskEvent(running.id, 'task.status', {
      taskId: running.id,
      status: 'RUNNING',
      previousStatus: 'DISPATCHED',
      executionMode: running.executionMode,
      occurredAt: running.updatedAt,
    });

    // Seed one session & completed task in SPACE_3303_ID for Carol (VIEWER) & David (ADMIN) RBAC tests
    const readonlySessionId = '88888888-8888-4888-8888-888888888803';
    const readonlyTaskId = '99999999-9999-4999-8999-999999999905';
    this.sessions.set(readonlySessionId, {
      id: readonlySessionId,
      spaceId: SPACE_3303_ID,
      ownerUserId: USER_DAVID_ID,
      title: '跨团队合规规范核查会话',
      status: 'ACTIVE',
      taskCount: 1,
      createdAt: '2026-11-21T10:00:00Z',
      updatedAt: '2026-11-21T10:15:00Z',
    });
    const readonlyTask: Task = {
      id: readonlyTaskId,
      spaceId: SPACE_3303_ID,
      sessionId: readonlySessionId,
      submittedBy: USER_DAVID_ID,
      operation: 'QNA',
      knowledgeBaseIds: [KB_5504_READONLY_SPACE_ID],
      input: {
        question: '跨团队安全合规手册的核心要求有哪些？',
      },
      status: 'SUCCEEDED',
      executionMode: 'FAKE_AGENT_MOCK',
      correlationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccc05',
      links: {
        self: `/api/v1/tasks/${readonlyTaskId}`,
        events: `/api/v1/tasks/${readonlyTaskId}/events`,
      },
      result: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05',
        resultType: 'MOCK_PLACEHOLDER',
        title: '问答结果展示投影（模拟模式）',
        summary: '[FakeAgentPort 模拟输出] 基于跨团队共享规范库占位摘要，仅供只读权限验证。',
        statusDetail: 'MOCK_RESULT',
        unansweredItems: ['真实跨文档证据解析待 KnowledgeWeaver 外部契约冻结后启用'],
        references: [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05',
            referenceType: 'EVIDENCE_SUMMARY',
            knowledgeBaseId: KB_5504_READONLY_SPACE_ID,
            resourceId: '66666666-6666-4666-8666-666666666607',
            resourceVersionId: '77777777-7777-4777-8777-777777777707',
            displayLabel: '跨团队安全合规手册.pdf',
            excerptSummary: '占位证据摘要：受平台空间权限保护，访问前须复核 spaceId 成员权限。',
            locatorHint: '第 1 页（占位位置提示）',
            opaqueRef: 'ref:mock:ev:05',
            authorizationRequired: true,
          },
        ],
        storageRef: 'proj_mock_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05',
        createdAt: '2026-11-21T10:15:00Z',
      },
      error: null,
      createdAt: '2026-11-21T10:10:00Z',
      updatedAt: '2026-11-21T10:15:00Z',
      finishedAt: '2026-11-21T10:15:00Z',
    };
    this.tasks.set(readonlyTask.id, readonlyTask);
    this.taskEvents.set(readonlyTask.id, [
      {
        seq: 1,
        id: 'evt_0001',
        event: 'task.snapshot',
        data: {
          taskId: readonlyTask.id,
          status: 'SUCCEEDED',
          executionMode: 'FAKE_AGENT_MOCK',
          latestEventId: 'evt_0001',
          result: cloneJson(readonlyTask.result),
          error: null,
          occurredAt: readonlyTask.updatedAt,
        },
      },
    ]);
  }

  private appendTaskEvent(
    taskId: string,
    event: TaskSseEventFrame['event'],
    data: TaskSseEventFrame['data']
  ): MockTaskEvent {
    const log = this.taskEvents.get(taskId) ?? [];
    const seq = (log[log.length - 1]?.seq ?? 0) + 1;
    const record: MockTaskEvent = {
      seq,
      id: `evt_${String(seq).padStart(4, '0')}`,
      event,
      data: cloneJson(data),
    };
    log.push(record);
    this.taskEvents.set(taskId, log);
    return record;
  }

  /** Test/demo hook: inserts or replaces a task directly (e.g., KW 13-tool investigation with historical citations). */
  seedTask(task: Task): void {
    this.tasks.set(task.id, cloneJson(task));
    this.taskEvents.set(task.id, [
      {
        seq: 1,
        id: 'evt_0001',
        event: 'task.snapshot',
        data: {
          taskId: task.id,
          status: task.status,
          executionMode: task.executionMode,
          latestEventId: 'evt_0001',
          result: cloneJson(task.result),
          error: cloneJson(task.error),
          occurredAt: task.updatedAt,
        },
      },
    ]);
  }

  /** Test/demo hook: moves a user-created task through the whole FakeAgent lifecycle. */
  advanceTaskToTerminal(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (task) {
      this.advanceTask(task);
    }
  }

  private advanceTask(task: Task): void {
    if (task.status === 'SUCCEEDED' || task.status === 'FAILED') {
      return;
    }
    const now = this.nowIso();
    const setStatus = (next: TaskStatus) => {
      const previous = task.status;
      task.status = next;
      task.updatedAt = now;
      this.appendTaskEvent(task.id, 'task.status', {
        taskId: task.id,
        status: next,
        previousStatus: previous,
        executionMode: task.executionMode,
        occurredAt: now,
      });
    };
    if (task.status === 'QUEUED') setStatus('DISPATCHED');
    if (task.status === 'DISPATCHED') setStatus('RUNNING');
    this.appendTaskEvent(task.id, 'task.progress', {
      taskId: task.id,
      stage: null,
      percent: null,
      message: '处理中（未确认量化进度前 percent 保持 null）',
      executionMode: task.executionMode,
      occurredAt: now,
    });
    if (task.input.question.includes('[mock-fail]')) {
      const error: TaskErrorSummary = {
        code: 'DEPENDENCY_UNAVAILABLE',
        message: '模拟执行失败：下游推理依赖暂不可用，请稍后重试或重新提交。',
        retryable: true,
        occurredAt: now,
      };
      task.status = 'FAILED';
      task.error = error;
      task.finishedAt = now;
      task.updatedAt = now;
      this.appendTaskEvent(task.id, 'task.failed', {
        taskId: task.id,
        status: 'FAILED',
        executionMode: task.executionMode,
        error,
        occurredAt: now,
      });
      return;
    }
    const result = this.buildMockResult(task, now);
    task.status = 'SUCCEEDED';
    task.result = result;
    task.error = null;
    task.finishedAt = now;
    task.updatedAt = now;
    this.appendTaskEvent(task.id, 'task.completed', {
      taskId: task.id,
      status: 'SUCCEEDED',
      executionMode: task.executionMode,
      result,
      occurredAt: now,
    });
  }

  private buildMockResult(task: Task, now: string): TaskResultProjection {
    const references: ResultReferenceItem[] = [];
    let index = 0;
    for (const kbId of task.knowledgeBaseIds) {
      index += 1;
      const resource = Array.from(this.resources.values()).find(
        (r) => r.knowledgeBaseId === kbId && r.status !== 'DELETED' && r.latestVersion
      );
      const suffix = String(index).padStart(2, '0');
      if (resource) {
        references.push({
          id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb${suffix}`,
          referenceType: 'EVIDENCE_SUMMARY',
          knowledgeBaseId: kbId,
          resourceId: resource.id,
          resourceVersionId: resource.latestVersion?.id ?? null,
          displayLabel: resource.displayName,
          excerptSummary: '占位证据摘要：受平台空间权限保护，访问前须复核 spaceId 成员权限。',
          locatorHint: '第 1 页（占位位置提示）',
          opaqueRef: `ref:mock:ev:${suffix}`,
          authorizationRequired: true,
        });
      } else {
        references.push({
          id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb${suffix}`,
          referenceType: 'OPAQUE_EXTERNAL_REF',
          knowledgeBaseId: kbId,
          resourceId: null,
          resourceVersionId: null,
          displayLabel: '外部引用（占位）',
          excerptSummary: null,
          locatorHint: null,
          opaqueRef: `ref:mock:opaque:${suffix}`,
          authorizationRequired: true,
        });
      }
    }
    return {
      id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa${task.id.slice(-4)}`,
      resultType: 'MOCK_PLACEHOLDER',
      title: '问答结果展示投影（模拟模式）',
      summary: '[FakeAgentPort 模拟输出] 基于所选知识库占位摘要，真实证据解析需等待 KnowledgeWeaver 契约冻结并接入 B08 后生成。',
      statusDetail: 'MOCK_RESULT',
      unansweredItems: ['真实跨文档数值交叉验证待 KnowledgeWeaver 外部契约冻结后启用'],
      references,
      storageRef: `proj_mock_${task.id}`,
      createdAt: now,
    };
  }

  private visibleSessions(actorId: string, spaceFilter: string | null, status: string | null): Session[] {
    const list: Session[] = [];
    for (const s of this.sessions.values()) {
      if (!this.getActiveMembership(s.spaceId, actorId)) continue;
      if (spaceFilter && s.spaceId !== spaceFilter) continue;
      if (status && s.status !== status) continue;
      list.push(cloneJson(s));
    }
    return list
      .reverse()
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  private handleGetSession(actorId: string, sessionId: string): { status: number; body: unknown } {
    if (!UUID_REGEX.test(sessionId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'sessionId 必须是有效 UUID', this.nextRequestId());
    }
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    if (!this.getActiveMembership(session.spaceId, actorId)) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    return { status: 200, body: cloneJson(session) };
  }

  private handleUpdateSession(
    actorId: string,
    sessionId: string,
    rawBody: unknown
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(sessionId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'sessionId 必须是有效 UUID', this.nextRequestId());
    }
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const space = this.spaces.get(session.spaceId);
    if (!space) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(space.id, actorId);
    if (!membership || membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (space.status === 'ARCHIVED') {
      return makeError(422, 'INVALID_STATE', '已归档空间不可修改会话', this.nextRequestId());
    }
    const input = (rawBody ?? {}) as Partial<UpdateSessionRequest>;
    if (input.title === undefined && input.status === undefined) {
      return makeError(400, 'INVALID_ARGUMENT', '必须至少提供 title 或 status', this.nextRequestId());
    }
    if (input.title !== undefined) {
      const trimmed = typeof input.title === 'string' ? input.title.trim() : '';
      if (trimmed.length < 1 || trimmed.length > 200) {
        return makeError(400, 'INVALID_ARGUMENT', '会话标题长度必须在 1 到 200 之间', this.nextRequestId());
      }
      session.title = trimmed;
    }
    if (input.status !== undefined) {
      if (input.status !== 'ACTIVE' && input.status !== 'ARCHIVED') {
        return makeError(400, 'INVALID_ARGUMENT', 'status 取值无效', this.nextRequestId());
      }
      session.status = input.status as SessionStatus;
    }
    session.updatedAt = new Date().toISOString();
    return { status: 200, body: cloneJson(session) };
  }

  private handleListSessions(actorId: string, url: URL): { status: number; body: unknown } {
    const pag = this.parsePagination(url);
    if ('error' in pag) return pag.error;
    const spaceId = url.searchParams.get('spaceId');
    if (spaceId !== null) {
      if (!UUID_REGEX.test(spaceId)) {
        return makeError(400, 'INVALID_ARGUMENT', 'spaceId 必须是有效 UUID', this.nextRequestId());
      }
      if (!this.getActiveMembership(spaceId, actorId)) {
        return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
      }
    }
    const status = url.searchParams.get('status');
    if (status !== null && status !== 'ACTIVE' && status !== 'ARCHIVED') {
      return makeError(400, 'INVALID_ARGUMENT', 'status 取值无效', this.nextRequestId());
    }
    const paged: SessionListResponse = this.paginate(
      this.visibleSessions(actorId, spaceId, status),
      pag.page,
      pag.pageSize
    );
    return { status: 200, body: paged };
  }

  private handleCreateSession(ctx: {
    actor: UserSummary;
    idempotencyKey: string | null;
    body: unknown;
  }): { status: number; body: unknown } {
    const pathname = '/api/v1/sessions';
    const idem = this.checkIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, ctx.body);
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;

    const input = (ctx.body ?? {}) as Partial<CreateSessionRequest>;
    if (typeof input.spaceId !== 'string' || !UUID_REGEX.test(input.spaceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'spaceId 必须是有效 UUID', this.nextRequestId());
    }
    const space = this.spaces.get(input.spaceId);
    if (!space) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(space.id, ctx.actor.id);
    if (!membership || membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (space.status === 'ARCHIVED') {
      return makeError(422, 'INVALID_STATE', '已归档空间不可创建会话', this.nextRequestId());
    }
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (title.length < 1 || title.length > 200) {
      return makeError(400, 'INVALID_ARGUMENT', '会话标题长度必须在 1 到 200 之间', this.nextRequestId(), [
        { field: 'title', reason: 'INVALID_LENGTH', code: 'SESSION_TITLE_INVALID', message: '请输入 1-200 字会话标题' },
      ]);
    }
    const now = this.nowIso();
    const created: Session = {
      id: this.nextUuid('88888888-8888'),
      spaceId: space.id,
      ownerUserId: ctx.actor.id,
      title,
      status: 'ACTIVE',
      taskCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(created.id, created);
    this.saveIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, idem.digest, 201, created);
    return { status: 201, body: cloneJson(created) };
  }

  private listTasksInternal(
    actorId: string,
    filter: { spaceId: string | null; sessionId: string | null; operation: string | null; status: string | null },
    url: URL
  ): { status: number; body: unknown } {
    const pag = this.parsePagination(url);
    if ('error' in pag) return pag.error;
    const list: Task[] = [];
    for (const t of this.tasks.values()) {
      if (!this.getActiveMembership(t.spaceId, actorId)) continue;
      if (filter.spaceId && t.spaceId !== filter.spaceId) continue;
      if (filter.sessionId && t.sessionId !== filter.sessionId) continue;
      if (filter.operation && t.operation !== filter.operation) continue;
      if (filter.status && t.status !== filter.status) continue;
      list.push(cloneJson(t));
    }
    list.reverse();
    const paged: TaskListResponse = this.paginate(list, pag.page, pag.pageSize);
    return { status: 200, body: paged };
  }

  private handleListTasks(actorId: string, url: URL): { status: number; body: unknown } {
    const spaceId = url.searchParams.get('spaceId');
    const sessionId = url.searchParams.get('sessionId');
    if (spaceId !== null) {
      if (!UUID_REGEX.test(spaceId)) {
        return makeError(400, 'INVALID_ARGUMENT', 'spaceId 必须是有效 UUID', this.nextRequestId());
      }
      if (!this.getActiveMembership(spaceId, actorId)) {
        return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
      }
    }
    if (sessionId !== null && !UUID_REGEX.test(sessionId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'sessionId 必须是有效 UUID', this.nextRequestId());
    }
    return this.listTasksInternal(
      actorId,
      {
        spaceId,
        sessionId,
        operation: url.searchParams.get('operation'),
        status: url.searchParams.get('status'),
      },
      url
    );
  }

  private handleListSessionTasks(
    actorId: string,
    sessionId: string,
    url: URL
  ): { status: number; body: unknown } {
    if (!UUID_REGEX.test(sessionId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'sessionId 必须是有效 UUID', this.nextRequestId());
    }
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    if (!this.getActiveMembership(session.spaceId, actorId)) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    return this.listTasksInternal(
      actorId,
      { spaceId: null, sessionId, operation: null, status: url.searchParams.get('status') },
      url
    );
  }

  private handleCreateTask(ctx: {
    actor: UserSummary;
    idempotencyKey: string | null;
    body: unknown;
  }): { status: number; body: unknown } {
    const pathname = '/api/v1/tasks';
    const idem = this.checkIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, ctx.body);
    if ('hit' in idem) return idem.hit;
    if ('conflict' in idem) return idem.conflict;

    const input = (ctx.body ?? {}) as Partial<CreateTaskRequest>;
    if (input.operation !== 'QNA' && input.operation !== 'INVESTIGATION') {
      return makeError(400, 'INVALID_ARGUMENT', 'operation 必须是 QNA 或 INVESTIGATION', this.nextRequestId());
    }
    if (typeof input.spaceId !== 'string' || !UUID_REGEX.test(input.spaceId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'spaceId 必须是有效 UUID', this.nextRequestId());
    }
    const kbIds = Array.isArray(input.knowledgeBaseIds) ? input.knowledgeBaseIds : [];
    if (kbIds.length < 1 || kbIds.length > 20 || kbIds.some((id) => typeof id !== 'string' || !UUID_REGEX.test(id))) {
      return makeError(400, 'INVALID_ARGUMENT', '至少选择一个知识库（最多 20 个有效 UUID）', this.nextRequestId(), [
        { field: 'knowledgeBaseIds', reason: 'REQUIRED', code: 'TASK_KB_REQUIRED', message: '请至少选择一个知识库' },
      ]);
    }
    const question = typeof input.input?.question === 'string' ? input.input.question.trim() : '';
    if (question.length < 1 || question.length > 4000) {
      return makeError(400, 'INVALID_ARGUMENT', '问题长度必须在 1 到 4000 之间', this.nextRequestId(), [
        { field: 'input.question', reason: 'INVALID_LENGTH', code: 'TASK_QUESTION_INVALID', message: '请输入 1-4000 字问题' },
      ]);
    }
    const space = this.spaces.get(input.spaceId);
    if (!space) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    const membership = this.getActiveMembership(space.id, ctx.actor.id);
    if (!membership || membership.role === 'VIEWER') {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    if (space.status === 'ARCHIVED') {
      return makeError(422, 'INVALID_STATE', '空间处于已归档状态，不允许发起任务', this.nextRequestId());
    }
    const uniqueKbIds = Array.from(new Set(kbIds));
    for (const kbId of uniqueKbIds) {
      const kb = this.knowledgeBases.get(kbId);
      if (!kb || kb.spaceId !== space.id) {
        return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
      }
      if (kb.status !== 'ACTIVE') {
        return makeError(422, 'INVALID_STATE', '只能选择 ACTIVE 状态的知识库发起任务', this.nextRequestId());
      }
    }
    let sessionId: string | null = null;
    if (input.sessionId !== undefined && input.sessionId !== null) {
      const session = this.sessions.get(input.sessionId);
      if (!session || session.spaceId !== space.id) {
        return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
      }
      if (session.status !== 'ACTIVE') {
        return makeError(422, 'INVALID_STATE', '目标会话处于已归档状态，不允许追加任务', this.nextRequestId());
      }
      sessionId = session.id;
    }

    const now = this.nowIso();
    const taskId = this.nextUuid('99999999-9999');
    const rawHints = Array.isArray(input.input?.focusHints) ? input.input.focusHints : [];
    if (rawHints.length > 10) {
      return makeError(400, 'INVALID_ARGUMENT', 'focusHints 最多允许 10 项', this.nextRequestId());
    }
    const focusHints = rawHints
      .filter((h): h is string => typeof h === 'string')
      .map((h) => h.trim())
      .filter((h) => h.length > 0 && h.length <= 200);
    const task: Task = {
      id: taskId,
      spaceId: space.id,
      sessionId,
      submittedBy: ctx.actor.id,
      operation: input.operation,
      knowledgeBaseIds: uniqueKbIds,
      input: focusHints && focusHints.length > 0 ? { question, focusHints } : { question },
      status: 'QUEUED',
      executionMode: 'FAKE_AGENT_MOCK',
      correlationId: this.nextUuid('cccccccc-cccc'),
      links: {
        self: `/api/v1/tasks/${taskId}`,
        events: `/api/v1/tasks/${taskId}/events`,
      },
      result: null,
      error: null,
      createdAt: now,
      updatedAt: now,
      finishedAt: null,
    };
    this.tasks.set(taskId, task);
    this.taskEvents.set(taskId, []);
    this.appendTaskEvent(taskId, 'task.snapshot', {
      taskId,
      status: 'QUEUED',
      executionMode: task.executionMode,
      latestEventId: 'evt_0001',
      result: null,
      error: null,
      occurredAt: now,
    });
    this.autoAdvanceTaskIds.add(taskId);
    if (sessionId) {
      const session = this.sessions.get(sessionId);
      if (session) {
        session.taskCount += 1;
        session.updatedAt = now;
      }
    }
    this.saveIdempotency(ctx.actor.id, 'POST', pathname, ctx.idempotencyKey, idem.digest, 202, task);
    return { status: 202, body: cloneJson(task) };
  }

  private handleGetTask(actorId: string, taskId: string): { status: number; body: unknown } {
    if (!UUID_REGEX.test(taskId)) {
      return makeError(400, 'INVALID_ARGUMENT', 'taskId 必须是有效 UUID', this.nextRequestId());
    }
    const task = this.tasks.get(taskId);
    if (!task) {
      return { status: 404, body: cloneJson(errorFixtures.cases.notFound404.response) };
    }
    if (!this.getActiveMembership(task.spaceId, actorId)) {
      return { status: 403, body: cloneJson(errorFixtures.cases.forbidden403.response) };
    }
    return { status: 200, body: cloneJson(task) };
  }

  private handleTaskEventStream(
    actorId: string,
    taskId: string,
    req: Request,
    url: URL
  ): Response {
    const access = this.handleGetTask(actorId, taskId);
    if (access.status !== 200) {
      return jsonResponse(access.status, access.body);
    }
    const task = this.tasks.get(taskId) as Task;
    if (this.autoAdvanceTaskIds.has(taskId)) {
      this.autoAdvanceTaskIds.delete(taskId);
      this.advanceTask(task);
    }
    const log = this.taskEvents.get(taskId) ?? [];
    const afterParam = url.searchParams.get('afterSeq');
    const lastEventIdHeader = req.headers.get('Last-Event-ID');
    if (lastEventIdHeader && lastEventIdHeader.trim().length > 128) {
      return jsonResponse(
        400,
        makeError(400, 'INVALID_ARGUMENT', 'Last-Event-ID 长度不能超过 128 个字符', this.nextRequestId()).body
      );
    }
    let after: number | null = null;
    if (afterParam !== null) {
      if (!/^\d+$/.test(afterParam)) {
        return jsonResponse(
          400,
          makeError(400, 'INVALID_ARGUMENT', 'afterSeq 必须为大于或等于 0 的整数', this.nextRequestId()).body
        );
      }
      after = Number(afterParam);
    } else {
      after = parseEventSeq(lastEventIdHeader);
    }
    const replayable = after !== null && (after === 0 || log.some((e) => e.seq === after));

    const frames: Array<{ id: string; event: string; data: unknown }> = [];
    if (after === null) {
      if (log.length > 0 && log[0]?.event === 'task.snapshot') {
        for (const e of log) {
          frames.push({ id: e.id, event: e.event, data: e.data });
        }
      } else {
        const latest = log[log.length - 1];
        frames.push({
          id: latest?.id ?? 'evt_0001',
          event: 'task.snapshot',
          data: {
            taskId: task.id,
            status: task.status,
            executionMode: task.executionMode,
            latestEventId: latest?.id ?? null,
            result: cloneJson(task.result),
            error: cloneJson(task.error),
            occurredAt: task.updatedAt,
          },
        });
        for (const e of log) {
          frames.push({ id: e.id, event: e.event, data: e.data });
        }
      }
    } else if (replayable) {
      for (const e of log) {
        if (e.seq > after) frames.push({ id: e.id, event: e.event, data: e.data });
      }
    } else {
      const latest = log[log.length - 1];
      frames.push({
        id: latest?.id ?? 'evt_0001',
        event: 'task.snapshot',
        data: {
          taskId: task.id,
          status: task.status,
          executionMode: task.executionMode,
          latestEventId: latest?.id ?? null,
          result: cloneJson(task.result),
          error: cloneJson(task.error),
          occurredAt: task.updatedAt,
        },
      });
    }
    const limited =
      this.sseMaxFramesPerConnection !== null ? frames.slice(0, this.sseMaxFramesPerConnection) : frames;
    const truncated = limited.length < frames.length;
    const keepOpen = !truncated && task.status !== 'SUCCEEDED' && task.status !== 'FAILED';
    const encoder = new TextEncoder();
    const signal = req.signal;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const f of limited) {
          controller.enqueue(
            encoder.encode(`id: ${f.id}\nevent: ${f.event}\ndata: ${JSON.stringify(f.data)}\n\n`)
          );
        }
        if (!keepOpen) {
          controller.close();
          return;
        }
        signal?.addEventListener(
          'abort',
          () => {
            try {
              controller.close();
            } catch {
              // already closed
            }
          },
          { once: true }
        );
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
    });
  }
}
