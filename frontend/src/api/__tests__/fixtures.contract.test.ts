import { describe, expect, it } from 'vitest';
import identityFixtures from '../../../../contracts/platform/fixtures/b01-b02-identity-spaces.json';
import kbResourceFixtures from '../../../../contracts/platform/fixtures/b03-b04-kb-resources.json';
import sessionTaskFixtures from '../../../../contracts/platform/fixtures/b05-b06-sessions-tasks.json';
import errorFixtures from '../../../../contracts/platform/fixtures/error-responses.json';
import paginationFixtures from '../../../../contracts/platform/fixtures/pagination-and-empty-states.json';
import sseTaskFixtures from '../../../../contracts/platform/fixtures/sse-task-events.json';
import type {
  AddSpaceMemberRequest,
  AgentSyncStatus,
  CreateKnowledgeBaseRequest,
  CreateOrganizationRequest,
  CreateSessionRequest,
  CreateSpaceRequest,
  CreateTaskRequest,
  CurrentActorResponse,
  ErrorCode,
  ErrorResponse,
  ExecutionMode,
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
  ResultReferenceType,
  Session,
  SessionListResponse,
  SessionStatus,
  Space,
  SpaceListResponse,
  SpaceMember,
  SpaceMemberListResponse,
  SpaceRole,
  SpaceStatus,
  SpaceType,
  Task,
  TaskCompletedEventPayload,
  TaskFailedEventPayload,
  TaskListResponse,
  TaskOperation,
  TaskProgressEventPayload,
  TaskResultStatusDetail,
  TaskResultType,
  TaskSnapshotEventPayload,
  TaskSseEventFrame,
  TaskStatus,
  TaskStatusEventPayload,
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
  | SessionStatus
  | TaskOperation
  | TaskStatus
  | ExecutionMode
  | ResultReferenceType
  | TaskResultType
  | TaskResultStatusDetail
  | TaskSseEventFrame['event']
  | 'METADATA_ONLY'
  | 'KW_SYNCED'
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
  'SYNC_PENDING',
  'SYNCED',
  'SYNC_FAILED',
] satisfies AgentSyncStatus[]);
const VALID_SESSION_STATUSES = new Set<string>(['ACTIVE', 'ARCHIVED'] satisfies SessionStatus[]);
const VALID_TASK_OPERATIONS = new Set<string>(['QNA', 'INVESTIGATION'] satisfies TaskOperation[]);
const VALID_TASK_STATUSES = new Set<string>([
  'QUEUED',
  'DISPATCHED',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
] satisfies TaskStatus[]);
const VALID_EXECUTION_MODES = new Set<string>([
  'FAKE_AGENT_MOCK',
  'UNBOUND',
  'KNOWLEDGEWEAVER',
] satisfies ExecutionMode[]);
const VALID_REFERENCE_TYPES = new Set<string>([
  'EVIDENCE_SUMMARY',
  'RESOURCE_LINK',
  'OPAQUE_EXTERNAL_REF',
] satisfies ResultReferenceType[]);
const VALID_RESULT_TYPES = new Set<string>([
  'ANSWER_SUMMARY',
  'INVESTIGATION_REPORT',
  'MOCK_PLACEHOLDER',
] satisfies TaskResultType[]);
const VALID_RESULT_STATUS_DETAILS = new Set<string>([
  'ANSWERED',
  'INSUFFICIENT',
  'CONFLICTED',
  'MOCK_RESULT',
] satisfies TaskResultStatusDetail[]);
const VALID_SSE_EVENT_TYPES = new Set<string>([
  'task.snapshot',
  'task.status',
  'task.progress',
  'task.completed',
  'task.failed',
] satisfies TaskSseEventFrame['event'][]);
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

// B05/B06 Sessions, Tasks & SSE compile-time assertions
const typedCreateSessionReq = sessionTaskFixtures.createSession.request
  .body satisfies JsonWidened<CreateSessionRequest>;
const typedCreateSessionRes = sessionTaskFixtures.createSession
  .response satisfies JsonWidened<Session>;
const typedListSessionsRes = sessionTaskFixtures.listSessions
  .response satisfies JsonWidened<SessionListResponse>;
const typedCreateTaskReq = sessionTaskFixtures.createTaskQueued.request
  .body satisfies JsonWidened<CreateTaskRequest>;
const typedCreateTaskRes = sessionTaskFixtures.createTaskQueued
  .response satisfies JsonWidened<Task>;
const typedTaskSucceededRes = sessionTaskFixtures.getTaskSucceededFakeAgent
  .response satisfies JsonWidened<Task>;
const typedTaskFailedRes = sessionTaskFixtures.getTaskFailed
  .response satisfies JsonWidened<Task>;
const typedListSessionTasksRes = sessionTaskFixtures.listSessionTasks
  .response satisfies JsonWidened<TaskListResponse>;

const typedSseNormalFrames =
  sseTaskFixtures.normalLifecycleSequence.frames satisfies JsonWidened<TaskSseEventFrame[]>;
const typedSseReconnectFrames =
  sseTaskFixtures.reconnectWithLastEventId.frames satisfies JsonWidened<TaskSseEventFrame[]>;
const typedSseFailureFrames =
  sseTaskFixtures.failureLifecycleSequence.frames satisfies JsonWidened<TaskSseEventFrame[]>;
const [snapshotFrameRaw, statusFrameRaw, , progressFrameRaw, completedFrameRaw] =
  sseTaskFixtures.normalLifecycleSequence.frames;
const [, failedFrameRaw] = sseTaskFixtures.failureLifecycleSequence.frames;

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

function assertSessionValid(session: JsonWidened<Session>): void {
  expect(session.id).toMatch(UUID_REGEX);
  expect(session.spaceId).toMatch(UUID_REGEX);
  expect(session.ownerUserId).toMatch(UUID_REGEX);
  expect(VALID_SESSION_STATUSES.has(session.status)).toBe(true);
  expect(session.taskCount).toBeGreaterThanOrEqual(0);
  expect(session.createdAt).toMatch(UTC_ISO_REGEX);
  expect(session.updatedAt).toMatch(UTC_ISO_REGEX);
}

function assertTaskValid(task: JsonWidened<Task>): void {
  expect(task.id).toMatch(UUID_REGEX);
  expect(task.spaceId).toMatch(UUID_REGEX);
  if (task.sessionId !== null) {
    expect(task.sessionId).toMatch(UUID_REGEX);
  }
  expect(task.submittedBy).toMatch(UUID_REGEX);
  expect(VALID_TASK_OPERATIONS.has(task.operation)).toBe(true);
  expect(task.knowledgeBaseIds.length).toBeGreaterThanOrEqual(1);
  task.knowledgeBaseIds.forEach((id) => expect(id).toMatch(UUID_REGEX));
  expect(task.input.question.length).toBeGreaterThan(0);
  expect(VALID_TASK_STATUSES.has(task.status)).toBe(true);
  expect(VALID_EXECUTION_MODES.has(task.executionMode)).toBe(true);
  expect(task.correlationId).toMatch(UUID_REGEX);
  expect(task.createdAt).toMatch(UTC_ISO_REGEX);
  expect(task.updatedAt).toMatch(UTC_ISO_REGEX);
  if (task.result) {
    expect(task.result.id).toMatch(UUID_REGEX);
    expect(VALID_RESULT_TYPES.has(task.result.resultType)).toBe(true);
    expect(VALID_RESULT_STATUS_DETAILS.has(task.result.statusDetail)).toBe(true);
    expect(task.result.createdAt).toMatch(UTC_ISO_REGEX);
    for (const ref of task.result.references) {
      expect(ref.id).toMatch(UUID_REGEX);
      expect(VALID_REFERENCE_TYPES.has(ref.referenceType)).toBe(true);
      expect(typeof ref.authorizationRequired).toBe('boolean');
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

  it('validates b05-b06-sessions-tasks.json and sse-task-events.json against OpenAPI Session/Task/SSE schemas', () => {
    expect(sessionTaskFixtures.contractLabel).toBe('KS-PLATFORM-API-v1.0-DRAFT');
    expect(typedCreateSessionReq.spaceId).toMatch(UUID_REGEX);
    assertSessionValid(typedCreateSessionRes);
    expect(typedListSessionsRes.total).toBe(1);
    typedListSessionsRes.items.forEach(assertSessionValid);

    expect(VALID_TASK_OPERATIONS.has(typedCreateTaskReq.operation)).toBe(true);
    assertTaskValid(typedCreateTaskRes);
    expect(typedCreateTaskRes.status).toBe('QUEUED');
    expect(typedCreateTaskRes.executionMode).toBe('FAKE_AGENT_MOCK');
    expect(typedCreateTaskRes.result).toBeNull();

    assertTaskValid(typedTaskSucceededRes);
    expect(typedTaskSucceededRes.status).toBe('SUCCEEDED');
    expect(typedTaskSucceededRes.result?.resultType).toBe('MOCK_PLACEHOLDER');
    expect(typedTaskSucceededRes.result?.statusDetail).toBe('MOCK_RESULT');
    expect(typedTaskSucceededRes.result?.references.every((r) => r.authorizationRequired)).toBe(true);

    assertTaskValid(typedTaskFailedRes);
    expect(typedTaskFailedRes.status).toBe('FAILED');
    expect(typedTaskFailedRes.error?.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(typedTaskFailedRes.error?.occurredAt).toMatch(UTC_ISO_REGEX);

    expect(typedListSessionTasksRes.total).toBe(1);
    typedListSessionTasksRes.items.forEach(assertTaskValid);

    expect(sseTaskFixtures.contractLabel).toBe('KS-PLATFORM-API-v1.0-DRAFT');
    for (const frame of [
      ...typedSseNormalFrames,
      ...typedSseReconnectFrames,
      ...typedSseFailureFrames,
    ]) {
      expect(frame.id).toMatch(/^evt_\d+$/);
      expect(VALID_SSE_EVENT_TYPES.has(frame.event)).toBe(true);
    }
    const snapshotPayload = snapshotFrameRaw?.data as JsonWidened<TaskSnapshotEventPayload>;
    const statusPayload = statusFrameRaw?.data as JsonWidened<TaskStatusEventPayload>;
    const progressPayload = progressFrameRaw?.data as JsonWidened<TaskProgressEventPayload>;
    const completedPayload = completedFrameRaw?.data as JsonWidened<TaskCompletedEventPayload>;
    const failedPayload = failedFrameRaw?.data as JsonWidened<TaskFailedEventPayload>;

    expect(snapshotPayload.status).toBe('QUEUED');
    expect(statusPayload.status).toBe('DISPATCHED');
    expect(progressPayload.stage).toBeNull();
    expect(progressPayload.percent).toBeNull();
    expect(completedPayload.status).toBe('SUCCEEDED');
    expect(failedPayload.status).toBe('FAILED');
  });

  it('contains zero KnowledgeWeaver internal model leakage in loaded fixtures', () => {
    const serialized = JSON.stringify({
      identityFixtures,
      kbResourceFixtures,
      sessionTaskFixtures,
      sseTaskFixtures,
      errorFixtures,
      paginationFixtures,
    });
    expect(serialized).not.toMatch(/EvidenceGraph|chunk_id|embedding_vector/i);
  });
});
