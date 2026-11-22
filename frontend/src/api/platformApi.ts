import type { PlatformFetchClient } from './client';
import { toPlatformApiError } from './errors';
import type {
  AddSpaceMemberRequest,
  CreateOrganizationRequest,
  CreateSpaceRequest,
  CurrentActorResponse,
  MembershipStatus,
  Organization,
  OrganizationListResponse,
  Space,
  SpaceListResponse,
  SpaceMember,
  SpaceMemberListResponse,
  SpaceStatus,
  SpaceType,
  UpdateSpaceMemberRequest,
} from './types';

function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.data !== undefined) {
    return result.data;
  }
  throw toPlatformApiError(result.error, result.response.status || 500);
}

export interface PageParams {
  page?: number;
  pageSize?: number;
}

export interface ListSpacesParams extends PageParams {
  type?: SpaceType;
  organizationId?: string;
  status?: SpaceStatus;
}

export interface ListOrgSpacesParams extends PageParams {
  status?: SpaceStatus;
}

export interface ListMembersParams extends PageParams {
  status?: MembershipStatus;
}

export class PlatformApi {
  private readonly client: PlatformFetchClient;

  constructor(client: PlatformFetchClient) {
    this.client = client;
  }

  async getCurrentActor(signal?: AbortSignal): Promise<CurrentActorResponse> {
    const res = await this.client.GET('/api/v1/me', { signal });
    return unwrap(res);
  }

  async listOrganizations(
    params: PageParams = {},
    signal?: AbortSignal
  ): Promise<OrganizationListResponse> {
    const res = await this.client.GET('/api/v1/organizations', {
      params: {
        query: {
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async createOrganization(
    body: CreateOrganizationRequest,
    idempotencyKey?: string,
    signal?: AbortSignal
  ): Promise<Organization> {
    const res = await this.client.POST('/api/v1/organizations', {
      params: {
        header: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async getOrganization(organizationId: string, signal?: AbortSignal): Promise<Organization> {
    const res = await this.client.GET('/api/v1/organizations/{organizationId}', {
      params: {
        path: { organizationId },
      },
      signal,
    });
    return unwrap(res);
  }

  async listOrganizationSpaces(
    organizationId: string,
    params: ListOrgSpacesParams = {},
    signal?: AbortSignal
  ): Promise<SpaceListResponse> {
    const res = await this.client.GET('/api/v1/organizations/{organizationId}/spaces', {
      params: {
        path: { organizationId },
        query: {
          status: params.status,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async listSpaces(params: ListSpacesParams = {}, signal?: AbortSignal): Promise<SpaceListResponse> {
    const res = await this.client.GET('/api/v1/spaces', {
      params: {
        query: {
          type: params.type,
          organizationId: params.organizationId,
          status: params.status,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async createSpace(
    body: CreateSpaceRequest,
    idempotencyKey?: string,
    signal?: AbortSignal
  ): Promise<Space> {
    const res = await this.client.POST('/api/v1/spaces', {
      params: {
        header: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async getSpace(spaceId: string, signal?: AbortSignal): Promise<Space> {
    const res = await this.client.GET('/api/v1/spaces/{spaceId}', {
      params: {
        path: { spaceId },
      },
      signal,
    });
    return unwrap(res);
  }

  async listSpaceMembers(
    spaceId: string,
    params: ListMembersParams = {},
    signal?: AbortSignal
  ): Promise<SpaceMemberListResponse> {
    const res = await this.client.GET('/api/v1/spaces/{spaceId}/members', {
      params: {
        path: { spaceId },
        query: {
          status: params.status,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async addSpaceMember(
    spaceId: string,
    body: AddSpaceMemberRequest,
    idempotencyKey?: string,
    signal?: AbortSignal
  ): Promise<SpaceMember> {
    const res = await this.client.POST('/api/v1/spaces/{spaceId}/members', {
      params: {
        path: { spaceId },
        header: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async updateSpaceMember(
    spaceId: string,
    userId: string,
    body: UpdateSpaceMemberRequest,
    signal?: AbortSignal
  ): Promise<SpaceMember> {
    const res = await this.client.PATCH('/api/v1/spaces/{spaceId}/members/{userId}', {
      params: {
        path: { spaceId, userId },
      },
      body,
      signal,
    });
    return unwrap(res);
  }
}
