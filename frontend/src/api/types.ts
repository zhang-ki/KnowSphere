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

export type KnowledgeBaseListResponse = components['schemas']['KnowledgeBaseListResponse'];
export type ResourceListResponse = components['schemas']['ResourceListResponse'];
export type SessionListResponse = components['schemas']['SessionListResponse'];
export type TaskListResponse = components['schemas']['TaskListResponse'];

export type ErrorCode = components['schemas']['ErrorCode'];
export type ErrorDetail = components['schemas']['ErrorDetail'];
export type ErrorPayload = components['schemas']['ErrorPayload'];
export type ErrorResponse = components['schemas']['ErrorResponse'];
