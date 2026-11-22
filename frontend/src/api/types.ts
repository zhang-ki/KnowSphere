import type { components, paths } from './generated/schema';

export type { components, paths };

export type UserStatus = components['schemas']['UserStatus'];
export type UserSummary = components['schemas']['UserSummary'];

export type OrganizationStatus = components['schemas']['OrganizationStatus'];
export type Organization = components['schemas']['Organization'];
export type CreateOrganizationRequest = components['schemas']['CreateOrganizationRequest'];
export type OrganizationListResponse = components['schemas']['OrganizationListResponse'];

export type SpaceType = components['schemas']['SpaceType'];
export type SpaceStatus = components['schemas']['SpaceStatus'];
export type SpaceRole = components['schemas']['SpaceRole'];
export type MembershipStatus = components['schemas']['MembershipStatus'];
export type Space = components['schemas']['Space'];
export type CreateSpaceRequest = components['schemas']['CreateSpaceRequest'];
export type SpaceListResponse = components['schemas']['SpaceListResponse'];

export type CurrentActorResponse = components['schemas']['CurrentActorResponse'];

export type SpaceMember = components['schemas']['SpaceMember'];
export type AddSpaceMemberRequest = components['schemas']['AddSpaceMemberRequest'];
export type UpdateSpaceMemberRequest = components['schemas']['UpdateSpaceMemberRequest'];
export type SpaceMemberListResponse = components['schemas']['SpaceMemberListResponse'];

export type KnowledgeBaseStatus = components['schemas']['KnowledgeBaseStatus'];
export type KnowledgeBase = components['schemas']['KnowledgeBase'];
export type CreateKnowledgeBaseRequest = components['schemas']['CreateKnowledgeBaseRequest'];
export type UpdateKnowledgeBaseRequest = components['schemas']['UpdateKnowledgeBaseRequest'];
export type KnowledgeBaseListResponse = components['schemas']['KnowledgeBaseListResponse'];

export type ResourceType = components['schemas']['ResourceType'];
export type RegisterableResourceType = components['schemas']['RegisterableResourceType'];
export type ResourceStatus = components['schemas']['ResourceStatus'];
export type ResourcePatchStatus = components['schemas']['ResourcePatchStatus'];
export type ResourceVersionStatus = components['schemas']['ResourceVersionStatus'];
export type AgentSyncStatus = components['schemas']['AgentSyncStatus'];
export type ResourceSourceSpecInput = components['schemas']['ResourceSourceSpecInput'];
export type ResourceSourceMetadata = components['schemas']['ResourceSourceMetadata'];
export type ResourceVersion = components['schemas']['ResourceVersion'];
export type ResourceVersionListResponse = components['schemas']['ResourceVersionListResponse'];
export type Resource = components['schemas']['Resource'];
export type RegisterResourceRequest = components['schemas']['RegisterResourceRequest'];
export type UploadFileResourceMultipart = components['schemas']['UploadFileResourceMultipart'];
export type UpdateResourceRequest = components['schemas']['UpdateResourceRequest'];
export type ResourceListResponse = components['schemas']['ResourceListResponse'];

export type SessionStatus = components['schemas']['SessionStatus'];
export type Session = components['schemas']['Session'];
export type CreateSessionRequest = components['schemas']['CreateSessionRequest'];
export type SessionListResponse = components['schemas']['SessionListResponse'];

export type TaskOperation = components['schemas']['TaskOperation'];
export type TaskStatus = components['schemas']['TaskStatus'];
export type ExecutionMode = components['schemas']['ExecutionMode'];
export type TaskInput = components['schemas']['TaskInput'];
export type CreateTaskRequest = components['schemas']['CreateTaskRequest'];
export type TaskLinks = components['schemas']['TaskLinks'];
export type ResultReferenceItem = components['schemas']['ResultReferenceItem'];
export type ResultReferenceType = ResultReferenceItem['referenceType'];
export type TaskResultProjection = components['schemas']['TaskResultProjection'];
export type TaskResultType = TaskResultProjection['resultType'];
export type TaskResultStatusDetail = TaskResultProjection['statusDetail'];
export type TaskErrorSummary = components['schemas']['TaskErrorSummary'];
export type Task = components['schemas']['Task'];
export type TaskListResponse = components['schemas']['TaskListResponse'];
export type TaskSnapshotEventPayload = components['schemas']['TaskSnapshotEventPayload'];
export type TaskStatusEventPayload = components['schemas']['TaskStatusEventPayload'];
export type TaskProgressEventPayload = components['schemas']['TaskProgressEventPayload'];
export type TaskCompletedEventPayload = components['schemas']['TaskCompletedEventPayload'];
export type TaskFailedEventPayload = components['schemas']['TaskFailedEventPayload'];
export type TaskSseEventFrame = components['schemas']['TaskSseEventFrame'];

export type ErrorCode = components['schemas']['ErrorCode'];
export type ErrorDetail = components['schemas']['ErrorDetail'];
export type ErrorPayload = components['schemas']['ErrorPayload'];
export type ErrorResponse = components['schemas']['ErrorResponse'];
