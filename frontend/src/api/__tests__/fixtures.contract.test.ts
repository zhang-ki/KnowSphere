import { describe, expect, it } from 'vitest';
import identityFixtures from '../../../../contracts/platform/fixtures/b01-b02-identity-spaces.json';
import kbResourceFixtures from '../../../../contracts/platform/fixtures/b03-b04-kb-resources.json';
import errorFixtures from '../../../../contracts/platform/fixtures/error-responses.json';
import paginationFixtures from '../../../../contracts/platform/fixtures/pagination-and-empty-states.json';
import type {
  AddSpaceMemberRequest,
  AgentSyncStatus,
  CreateKnowledgeBaseRequest,
  CreateOrganizationRequest,
  CreateSpaceRequest,
  CurrentActorResponse,
  ErrorCode,
  ErrorResponse,
  KnowledgeBase,
  KnowledgeBaseListResponse,
  KnowledgeBaseStatus,
  MembershipStatus,
  Organization,
  OrganizationListResponse,
  OrganizationStatus,
  RegisterableResourceType,
  RegisterResourceRequest,
  Resource,
  ResourceListResponse,
  ResourcePatchStatus,
  ResourceStatus,
  ResourceType,
  ResourceVersionListResponse,
  ResourceVersionStatus,
  SessionListResponse,
  Space,
  SpaceListResponse,
  SpaceMember,
  SpaceMemberListResponse,
  SpaceRole,
  SpaceStatus,
  SpaceType,
  TaskListResponse,
  UpdateKnowledgeBaseRequest,
  UpdateResourceRequest,
  UpdateSpaceMemberRequest,
  UserStatus,
} from '../types';

type SchemaEnumStrings =
  | UserStatus
  | OrganizationStatus
  | SpaceType
  | SpaceStatus
  | SpaceRole
  | MembershipStatus
  | KnowledgeBaseStatus
  | ResourceType
  | RegisterableResourceType
  | ResourceStatus
  | ResourcePatchStatus
  | ResourceVersionStatus
  | AgentSyncStatus
  | 'METADATA_ONLY'
  | ErrorCode;

// TypeScript widens imported JSON string literals to `string`.
// `JsonWidened<T>` preserves every OpenAPI property name, array/object shape, and nullability
// while allowing JSON-imported string literals before runtime enum validation.
type JsonWidened<T> = T extends SchemaEnumStrings
  ? string
  : T extends (infer U)[]
    ? JsonWidened<U>[]
    : T extends Record<string, unknown>
      ? { [K in keyof T]: JsonWidened<T[K]> }
      : T;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UTC_ISO_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const SHA256_REGEX = /^[0-9a-f]{64}$/;

const VALID_USER_STATUSES = new Set<string>(['ACTIVE', 'DISABLED'] satisfies UserStatus[]);
const VALID_ORG_STATUSES = new Set<string>(['ACTIVE', 'ARCHIVED'] satisfies OrganizationStatus[]);
const VALID_SPACE_TYPES = new Set<string>(['PERSONAL', 'TEAM'] satisfies SpaceType[]);
const VALID_SPACE_STATUSES = new Set<string>(['ACTIVE', 'ARCHIVED'] satisfies SpaceStatus[]);
const VALID_SPACE_ROLES = new Set<string>([
  'OWNER',
  'ADMIN',
  'EDITOR',
  'CONTRIBUTOR',
  'VIEWER',
] satisfies SpaceRole[]);
const VALID_MEMBERSHIP_STATUSES = new Set<string>([
  'ACTIVE',
  'INVITED',
  'REMOVED',
] satisfies MembershipStatus[]);
const VALID_KB_STATUSES = new Set<string>(['ACTIVE', 'ARCHIVED'] satisfies KnowledgeBaseStatus[]);
const VALID_RESOURCE_TYPES = new Set<string>([
  'FILE',
  'WEB_PAGE',
  'GIT_REPOSITORY',
] satisfies ResourceType[]);
const VALID_RESOURCE_STATUSES = new Set<string>([
  'REGISTERED',
  'STORED',
  'ARCHIVED',
  'DELETED',
] satisfies ResourceStatus[]);
const VALID_VERSION_STATUSES = new Set<string>([
  'STORED',
  'REGISTERED',
  'FAILED',
  'DELETED',
] satisfies ResourceVersionStatus[]);
const VALID_AGENT_SYNC_STATUSES = new Set<string>([
  'NOT_APPLICABLE',
  'SYNC_PENDING_CONTRACT',
] satisfies AgentSyncStatus[]);
const VALID_ERROR_CODES = new Set<string>([
  'INVALID_ARGUMENT',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'INVALID_STATE',
  'RATE_LIMITED',
  'DEPENDENCY_UNAVAILABLE',
  'INTERNAL_ERROR',
] satisfies ErrorCode[]);

// Compile-time structural OpenAPI schema assertions (fail `tsc --noEmit` on any field/type drift)
const typedMe = identityFixtures.me.response satisfies JsonWidened<CurrentActorResponse>;
const typedCreateOrgReq = identityFixtures.createOrganization.request
  .body satisfies JsonWidened<CreateOrganizationRequest>;
const typedCreateOrgRes = identityFixtures.createOrganization
  .response satisfies JsonWidened<Organization>;
const typedListOrgs = identityFixtures.listOrganizations
  .response satisfies JsonWidened<OrganizationListResponse>;
const typedGetOrg = identityFixtures.getOrganization.response satisfies JsonWidened<Organization>;
const typedEmptyOrgSpaces = identityFixtures.listOrganizationSpacesEmpty
  .response satisfies JsonWidened<SpaceListResponse>;
const typedCreateSpaceReq = identityFixtures.createTeamSpace.request
  .body satisfies JsonWidened<CreateSpaceRequest>;
const typedCreateSpaceRes = identityFixtures.createTeamSpace
  .response satisfies JsonWidened<Space>;
const typedGetSpace = identityFixtures.getSpace.response satisfies JsonWidened<Space>;
const typedListMembers = identityFixtures.listSpaceMembers
  .response satisfies JsonWidened<SpaceMemberListResponse>;
const typedAddMemberReq = identityFixtures.addSpaceMember.request
  .body satisfies JsonWidened<AddSpaceMemberRequest>;
const typedAddMemberRes = identityFixtures.addSpaceMember
  .response satisfies JsonWidened<SpaceMember>;
const typedPatchRoleReq = identityFixtures.patchSpaceMemberRole.request
  .body satisfies JsonWidened<UpdateSpaceMemberRequest>;
const typedPatchRoleRes = identityFixtures.patchSpaceMemberRole
  .response satisfies JsonWidened<SpaceMember>;
const typedRemoveMemberReq = identityFixtures.removeSpaceMember.request
  .body satisfies JsonWidened<UpdateSpaceMemberRequest>;
const typedRemoveMemberRes = identityFixtures.removeSpaceMember
  .response satisfies JsonWidened<SpaceMember>;

// B03/B04 KnowledgeBases & Resources compile-time assertions
const typedCreateKbReq = kbResourceFixtures.createKnowledgeBase.request
  .body satisfies JsonWidened<CreateKnowledgeBaseRequest>;
const typedCreateKbRes = kbResourceFixtures.createKnowledgeBase
  .response satisfies JsonWidened<KnowledgeBase>;
const typedListKbsRes = kbResourceFixtures.listKnowledgeBases
  .response satisfies JsonWidened<KnowledgeBaseListResponse>;
const typedArchiveKbReq = kbResourceFixtures.archiveKnowledgeBase.request
  .body satisfies JsonWidened<UpdateKnowledgeBaseRequest>;
const typedArchiveKbRes = kbResourceFixtures.archiveKnowledgeBase
  .response satisfies JsonWidened<KnowledgeBase>;
const typedRegWebReq = kbResourceFixtures.registerWebPageResource.request
  .body satisfies JsonWidened<RegisterResourceRequest>;
const typedRegWebRes = kbResourceFixtures.registerWebPageResource
  .response satisfies JsonWidened<Resource>;
const typedRegGitReq = kbResourceFixtures.registerGitRepositoryResource.request
  .body satisfies JsonWidened<RegisterResourceRequest>;
const typedRegGitRes = kbResourceFixtures.registerGitRepositoryResource
  .response satisfies JsonWidened<Resource>;
const typedUploadFileRes = kbResourceFixtures.uploadFileResource
  .response satisfies JsonWidened<Resource>;
const typedListResourcesRes = kbResourceFixtures.listResources
  .response satisfies JsonWidened<ResourceListResponse>;
const typedListVersionsRes = kbResourceFixtures.listResourceVersions
  .response satisfies JsonWidened<ResourceVersionListResponse>;
const typedArchiveResourceReq = kbResourceFixtures.archiveResource.request
  .body satisfies JsonWidened<UpdateResourceRequest>;
const typedArchiveResourceRes = kbResourceFixtures.archiveResource
  .response satisfies JsonWidened<Resource>;
const typedSoftDeleteResourceRes = kbResourceFixtures.softDeleteResource
  .response satisfies JsonWidened<Resource>;

const typedErrorCases = {
  invalidArgument400: errorFixtures.cases.invalidArgument400
    .response satisfies JsonWidened<ErrorResponse>,
  unauthenticated401: errorFixtures.cases.unauthenticated401
    .response satisfies JsonWidened<ErrorResponse>,
  forbidden403: errorFixtures.cases.forbidden403.response satisfies JsonWidened<ErrorResponse>,
  notFound404: errorFixtures.cases.notFound404.response satisfies JsonWidened<ErrorResponse>,
  idempotencyConflict409: errorFixtures.cases.idempotencyConflict409
    .response satisfies JsonWidened<ErrorResponse>,
  stateConflict409: errorFixtures.cases.stateConflict409
    .response satisfies JsonWidened<ErrorResponse>,
  payloadTooLarge413: errorFixtures.cases.payloadTooLarge413
    .response satisfies JsonWidened<ErrorResponse>,
  unsupportedMediaType415: errorFixtures.cases.unsupportedMediaType415
    .response satisfies JsonWidened<ErrorResponse>,
  invalidState422: errorFixtures.cases.invalidState422
    .response satisfies JsonWidened<ErrorResponse>,
  rateLimited429: errorFixtures.cases.rateLimited429.response satisfies JsonWidened<ErrorResponse>,
  internalError500: errorFixtures.cases.internalError500
    .response satisfies JsonWidened<ErrorResponse>,
  dependencyUnavailable503: errorFixtures.cases.dependencyUnavailable503
    .response satisfies JsonWidened<ErrorResponse>,
};

const typedPagination = {
  emptyKnowledgeBases: paginationFixtures.emptyKnowledgeBases
    .response satisfies JsonWidened<KnowledgeBaseListResponse>,
  emptyResources: paginationFixtures.emptyResources
    .response satisfies JsonWidened<ResourceListResponse>,
  emptySessions: paginationFixtures.emptySessions
    .response satisfies JsonWidened<SessionListResponse>,
  emptyTasks: paginationFixtures.emptyTasks.response satisfies JsonWidened<TaskListResponse>,
  paginatedSpacesPage1Of2: paginationFixtures.paginatedSpacesPage1Of2
    .response satisfies JsonWidened<SpaceListResponse>,
  paginatedSpacesPage2Of2: paginationFixtures.paginatedSpacesPage2Of2
    .response satisfies JsonWidened<SpaceListResponse>,
  paginatedSpacesBeyondEnd: paginationFixtures.paginatedSpacesBeyondEnd
    .response satisfies JsonWidened<SpaceListResponse>,
};

function assertSpaceValid(space: JsonWidened<Space>): void {
  expect(space.id).toMatch(UUID_REGEX);
  expect(space.ownerUserId).toMatch(UUID_REGEX);
  expect(VALID_SPACE_TYPES.has(space.type)).toBe(true);
  expect(VALID_SPACE_ROLES.has(space.role)).toBe(true);
  expect(VALID_SPACE_STATUSES.has(space.status)).toBe(true);
  expect(space.createdAt).toMatch(UTC_ISO_REGEX);
  expect(space.updatedAt).toMatch(UTC_ISO_REGEX);
}

function assertKnowledgeBaseValid(kb: JsonWidened<KnowledgeBase>): void {
  expect(kb.id).toMatch(UUID_REGEX);
  expect(kb.spaceId).toMatch(UUID_REGEX);
  expect(kb.createdBy).toMatch(UUID_REGEX);
  expect(VALID_KB_STATUSES.has(kb.status)).toBe(true);
  expect(kb.resourceCount).toBeGreaterThanOrEqual(0);
  expect(kb.createdAt).toMatch(UTC_ISO_REGEX);
  expect(kb.updatedAt).toMatch(UTC_ISO_REGEX);
}

function assertResourceValid(resource: JsonWidened<Resource>): void {
  expect(resource.id).toMatch(UUID_REGEX);
  expect(resource.knowledgeBaseId).toMatch(UUID_REGEX);
  expect(resource.spaceId).toMatch(UUID_REGEX);
  expect(resource.createdBy).toMatch(UUID_REGEX);
  expect(VALID_RESOURCE_TYPES.has(resource.type)).toBe(true);
  expect(VALID_RESOURCE_STATUSES.has(resource.status)).toBe(true);
  expect(VALID_AGENT_SYNC_STATUSES.has(resource.agentSyncStatus)).toBe(true);
  expect(resource.createdAt).toMatch(UTC_ISO_REGEX);
  expect(resource.updatedAt).toMatch(UTC_ISO_REGEX);
  if (resource.latestVersion) {
    expect(resource.latestVersion.id).toMatch(UUID_REGEX);
    expect(resource.latestVersion.resourceId).toBe(resource.id);
    expect(VALID_VERSION_STATUSES.has(resource.latestVersion.status)).toBe(true);
    if (resource.latestVersion.checksumSha256) {
      expect(resource.latestVersion.checksumSha256).toMatch(SHA256_REGEX);
    }
  }
}

describe('OpenAPI fixture type & contract conformance', () => {
  it('validates b01-b02-identity-spaces.json against UUID, UTC, and OpenAPI enums', () => {
    expect(identityFixtures.contractLabel).toBe('KS-PLATFORM-API-v1.0-DRAFT');
    expect(typedMe.user.id).toMatch(UUID_REGEX);
    expect(VALID_USER_STATUSES.has(typedMe.user.status)).toBe(true);
    expect(typedMe.personalSpaceId).toMatch(UUID_REGEX);
    expect(typedMe.spaces).toHaveLength(2);
    typedMe.spaces.forEach(assertSpaceValid);
    expect(typedMe.organizations).toHaveLength(1);
    typedMe.organizations.forEach((org) => {
      expect(org.id).toMatch(UUID_REGEX);
      expect(VALID_ORG_STATUSES.has(org.status)).toBe(true);
      expect(org.createdAt).toMatch(UTC_ISO_REGEX);
    });

    expect(typedCreateOrgReq.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(typedCreateOrgRes.createdAt).toMatch(UTC_ISO_REGEX);
    expect(typedListOrgs.total).toBe(1);
    expect(typedGetOrg.id).toBe(typedCreateOrgRes.id);
    expect(typedEmptyOrgSpaces.items).toEqual([]);
    expect(typedEmptyOrgSpaces.total).toBe(0);

    expect(typedCreateSpaceReq.type).toBe('TEAM');
    assertSpaceValid(typedCreateSpaceRes);
    assertSpaceValid(typedGetSpace);

    expect(
      typedListMembers.items.every(
        (m) =>
          UUID_REGEX.test(m.id) &&
          UUID_REGEX.test(m.userId) &&
          VALID_SPACE_ROLES.has(m.role) &&
          VALID_MEMBERSHIP_STATUSES.has(m.status)
      )
    ).toBe(true);
    expect(VALID_SPACE_ROLES.has(typedAddMemberReq.role)).toBe(true);
    expect(VALID_MEMBERSHIP_STATUSES.has(typedAddMemberRes.status)).toBe(true);
    expect(typedPatchRoleReq.role).toBe('CONTRIBUTOR');
    expect(typedPatchRoleRes.role).toBe('CONTRIBUTOR');
    expect(typedRemoveMemberReq.status).toBe('REMOVED');
    expect(typedRemoveMemberRes.status).toBe('REMOVED');
  });

  it('validates b03-b04-kb-resources.json against OpenAPI KnowledgeBase, Resource, and ResourceVersion schemas', () => {
    expect(kbResourceFixtures.contractLabel).toBe('KS-PLATFORM-API-v1.0-DRAFT');
    expect(typedCreateKbReq.name).toBe('市场与行业研究库');
    assertKnowledgeBaseValid(typedCreateKbRes);
    expect(typedListKbsRes.total).toBe(2);
    typedListKbsRes.items.forEach(assertKnowledgeBaseValid);
    expect(typedArchiveKbReq.status).toBe('ARCHIVED');
    assertKnowledgeBaseValid(typedArchiveKbRes);

    expect(typedRegWebReq.type).toBe('WEB_PAGE');
    assertResourceValid(typedRegWebRes);
    expect(typedRegWebRes.sourceMetadata?.registrationMode).toBe('METADATA_ONLY');

    expect(typedRegGitReq.type).toBe('GIT_REPOSITORY');
    assertResourceValid(typedRegGitRes);
    expect(typedRegGitRes.sourceMetadata?.registrationMode).toBe('METADATA_ONLY');
    expect(typedRegGitRes.sourceMetadata?.branch).toBe('main');

    assertResourceValid(typedUploadFileRes);
    expect(typedUploadFileRes.type).toBe('FILE');
    expect(typedUploadFileRes.latestVersion?.versionNo).toBe(2);

    expect(typedListResourcesRes.total).toBe(2);
    typedListResourcesRes.items.forEach(assertResourceValid);

    expect(typedListVersionsRes.total).toBe(2);
    typedListVersionsRes.items.forEach((v) => {
      expect(v.id).toMatch(UUID_REGEX);
      expect(v.resourceId).toMatch(UUID_REGEX);
      expect(VALID_VERSION_STATUSES.has(v.status)).toBe(true);
      expect(v.checksumSha256).toMatch(SHA256_REGEX);
      expect(v.createdAt).toMatch(UTC_ISO_REGEX);
    });

    expect(typedArchiveResourceReq.status).toBe('ARCHIVED');
    assertResourceValid(typedArchiveResourceRes);
    expect(typedArchiveResourceRes.status).toBe('ARCHIVED');
    expect(typedArchiveResourceRes.archivedAt).toMatch(UTC_ISO_REGEX);

    assertResourceValid(typedSoftDeleteResourceRes);
    expect(typedSoftDeleteResourceRes.status).toBe('DELETED');
    expect(typedSoftDeleteResourceRes.deletedAt).toMatch(UTC_ISO_REGEX);
  });

  it('validates all 12 standard ErrorResponse cases in error-responses.json', () => {
    expect(errorFixtures.contractLabel).toBe('KS-PLATFORM-API-v1.0-DRAFT');
    for (const [caseName, payload] of Object.entries(typedErrorCases)) {
      expect(VALID_ERROR_CODES.has(payload.error.code), caseName).toBe(true);
      expect(payload.error.message, caseName).toBeTruthy();
      expect(payload.error.requestId, caseName).toBeTruthy();
      expect(Array.isArray(payload.error.details), caseName).toBe(true);
    }
  });

  it('validates pagination boundaries and empty states in pagination-and-empty-states.json', () => {
    expect(paginationFixtures.contractLabel).toBe('KS-PLATFORM-API-v1.0-DRAFT');
    expect(typedPagination.emptyKnowledgeBases.total).toBe(0);
    expect(typedPagination.emptyResources.items).toHaveLength(0);
    expect(typedPagination.emptySessions.items).toHaveLength(0);
    expect(typedPagination.emptyTasks.items).toHaveLength(0);
    expect(typedPagination.paginatedSpacesPage1Of2.total).toBe(2);
    typedPagination.paginatedSpacesPage1Of2.items.forEach(assertSpaceValid);
    expect(typedPagination.paginatedSpacesPage2Of2.page).toBe(2);
    typedPagination.paginatedSpacesPage2Of2.items.forEach(assertSpaceValid);
    expect(typedPagination.paginatedSpacesBeyondEnd.items).toEqual([]);
  });

  it('contains zero KnowledgeWeaver internal model leakage in loaded fixtures', () => {
    const serialized = JSON.stringify({
      identityFixtures,
      kbResourceFixtures,
      errorFixtures,
      paginationFixtures,
    });
    expect(serialized).not.toMatch(/EvidenceGraph|chunk_id|embedding_vector/i);
  });
});
