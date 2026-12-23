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
export type UpdateSpaceRequest = components['schemas']['UpdateSpaceRequest'];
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
export type ResourceSyncStage = components['schemas']['ResourceSyncStage'];
export type GitRefKind = components['schemas']['GitRefKind'];
export type DiffDetailLevel = components['schemas']['DiffDetailLevel'];
export type ContextReadMode = components['schemas']['ContextReadMode'];
export type CallGraphDirection = components['schemas']['CallGraphDirection'];
export type ResourceSourceSpecInput = components['schemas']['ResourceSourceSpecInput'];
export type ResourceSourceMetadata = components['schemas']['ResourceSourceMetadata'];
export type ResourceVersion = components['schemas']['ResourceVersion'];
export type ResourceVersionListResponse = components['schemas']['ResourceVersionListResponse'];
export type Resource = components['schemas']['Resource'];
export type RegisterResourceRequest = components['schemas']['RegisterResourceRequest'];
export type UploadFileResourceMultipart = components['schemas']['UploadFileResourceMultipart'];
export type UpdateResourceRequest = components['schemas']['UpdateResourceRequest'];
export type ResourceListResponse = components['schemas']['ResourceListResponse'];

export type RefreshResourceRequest = components['schemas']['RefreshResourceRequest'];
export type ResourceRefreshResponse = components['schemas']['ResourceRefreshResponse'];
export type SourceRevisionItem = components['schemas']['SourceRevisionItem'];
export type SourceRevisionListResponse = components['schemas']['SourceRevisionListResponse'];
export type ResourceVersionDiffRequest = components['schemas']['ResourceVersionDiffRequest'];
export type FileDiffItem = components['schemas']['FileDiffItem'];
export type TextDiffHunkItem = components['schemas']['TextDiffHunkItem'];
export type CodeStructureChangeItem = components['schemas']['CodeStructureChangeItem'];
export type CallRelationChangeItem = components['schemas']['CallRelationChangeItem'];
export type SemanticChangeSummaryItem = components['schemas']['SemanticChangeSummaryItem'];
export type CallGraphEdgeItem = components['schemas']['CallGraphEdgeItem'];
export type ImpactAnalysisItem = components['schemas']['ImpactAnalysisItem'];
export type ResourceVersionDiffResponse = components['schemas']['ResourceVersionDiffResponse'];
export type OutlineEntryItem = components['schemas']['OutlineEntryItem'];
export type DocumentOutlineItem = components['schemas']['DocumentOutlineItem'];
export type ResourceOutlineResponse = components['schemas']['ResourceOutlineResponse'];
export type ResourceContextReadRequest = components['schemas']['ResourceContextReadRequest'];
export type ContextPassageItem = components['schemas']['ContextPassageItem'];
export type ResourceContextReadResponse = components['schemas']['ResourceContextReadResponse'];
export type ResourceGrepRequest = components['schemas']['ResourceGrepRequest'];
export type GrepMatchItem = components['schemas']['GrepMatchItem'];
export type ResourceGrepResponse = components['schemas']['ResourceGrepResponse'];
export type ResourceCallGraphResponse = components['schemas']['ResourceCallGraphResponse'];

export type SessionStatus = components['schemas']['SessionStatus'];
export type Session = components['schemas']['Session'];
export type CreateSessionRequest = components['schemas']['CreateSessionRequest'];
export type UpdateSessionRequest = components['schemas']['UpdateSessionRequest'];
export type SessionListResponse = components['schemas']['SessionListResponse'];

export type TaskOperation = components['schemas']['TaskOperation'];
export type TaskStatus = components['schemas']['TaskStatus'];
export type ExecutionMode = components['schemas']['ExecutionMode'];
export type TaskInput = components['schemas']['TaskInput'];
export type CreateTaskRequest = components['schemas']['CreateTaskRequest'];
export type TaskLinks = components['schemas']['TaskLinks'];
export type ResultReferenceItem = components['schemas']['ResultReferenceItem'];
export type ResultReferenceType = ResultReferenceItem['referenceType'];
export type ToolTraceItem = components['schemas']['ToolTraceItem'];
export type IntentBudgetItem = components['schemas']['IntentBudgetItem'];
export type IntentTraceItem = components['schemas']['IntentTraceItem'];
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

export type VerificationCodePurpose = components['schemas']['VerificationCodePurpose'];
export type SendEmailCodeRequest = components['schemas']['SendEmailCodeRequest'];
export type SendEmailCodeResponse = components['schemas']['SendEmailCodeResponse'];
export type RegisterWithEmailRequest = components['schemas']['RegisterWithEmailRequest'];
export type LoginWithPasswordRequest = components['schemas']['LoginWithPasswordRequest'];
export type LoginWithEmailCodeRequest = components['schemas']['LoginWithEmailCodeRequest'];
export type AuthSessionResponse = components['schemas']['AuthSessionResponse'];
export type LogoutResponse = components['schemas']['LogoutResponse'];
export type OrganizationInvitationRole = components['schemas']['OrganizationInvitationRole'];
export type InvitationSpaceRole = components['schemas']['InvitationSpaceRole'];
export type OrganizationInvitationStatus = components['schemas']['OrganizationInvitationStatus'];
export type CreateOrganizationInvitationRequest =
  components['schemas']['CreateOrganizationInvitationRequest'];
export type OrganizationInvitation = components['schemas']['OrganizationInvitation'];
