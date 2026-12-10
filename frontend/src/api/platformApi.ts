import type { PlatformFetchClient } from './client';
import { toPlatformApiError } from './errors';
import type {
  AddSpaceMemberRequest,
  CallGraphDirection,
  CreateKnowledgeBaseRequest,
  CreateOrganizationRequest,
  CreateSessionRequest,
  CreateSpaceRequest,
  CreateTaskRequest,
  CurrentActorResponse,
  Session,
  SessionListResponse,
  SessionStatus,
  UpdateSessionRequest,
  SourceRevisionListResponse,
  Task,
  TaskListResponse,
  TaskOperation,
  TaskStatus,
  KnowledgeBase,
  KnowledgeBaseListResponse,
  KnowledgeBaseStatus,
  MembershipStatus,
  Organization,
  OrganizationListResponse,
  RefreshResourceRequest,
  RegisterResourceRequest,
  Resource,
  ResourceCallGraphResponse,
  ResourceContextReadRequest,
  ResourceContextReadResponse,
  ResourceGrepRequest,
  ResourceGrepResponse,
  ResourceListResponse,
  ResourceOutlineResponse,
  ResourceRefreshResponse,
  ResourceStatus,
  ResourceType,
  ResourceVersionDiffRequest,
  ResourceVersionDiffResponse,
  ResourceVersionListResponse,
  Space,
  SpaceListResponse,
  SpaceMember,
  SpaceMemberListResponse,
  SpaceStatus,
  SpaceType,
  UpdateSpaceRequest,
  UpdateKnowledgeBaseRequest,
  UpdateResourceRequest,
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

export interface ListKnowledgeBasesParams extends PageParams {
  status?: KnowledgeBaseStatus;
}

export interface ListResourcesParams extends PageParams {
  type?: ResourceType;
  status?: ResourceStatus;
  includeArchived?: boolean;
  q?: string;
}

export interface ListSessionsParams extends PageParams {
  spaceId?: string;
  status?: SessionStatus;
}

export interface ListSessionTasksParams extends PageParams {
  status?: TaskStatus;
}

export interface ListTasksParams extends PageParams {
  spaceId?: string;
  sessionId?: string;
  operation?: TaskOperation;
  status?: TaskStatus;
}

export interface ListResourceRevisionsParams {
  branch?: string;
  commitPrefix?: string;
  since?: string;
  until?: string;
  offset?: number;
  limit?: number;
}

export interface GetResourceOutlineParams {
  path?: string;
  revisionId?: string;
  maxDepth?: number;
  limit?: number;
}

export interface TraceResourceCallGraphParams {
  symbol: string;
  revisionId?: string;
  direction?: CallGraphDirection;
  maxDepth?: number;
}

export interface OpenTaskEventStreamOptions {
  /** Last successfully received SSE frame id; sent as Last-Event-ID header. */
  lastEventId?: string | null;
  /** Numeric resume sequence (afterSeq); sent as query for backends that support it. */
  afterSeq?: number | null;
  signal?: AbortSignal;
}

export interface UploadTransferProgress {
  loadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
}

export interface UploadMultipartMetadata {
  file: File;
  fileName: string;
  sizeBytes: number;
  mediaType: string;
  resourceId: string | null;
  displayName: string | null;
  sourceRevision: string | null;
}

export interface UploadFileResourceOptions {
  file: File;
  resourceId?: string | null;
  displayName?: string | null;
  sourceRevision?: string | null;
  idempotencyKey?: string;
  signal?: AbortSignal;
  onUploadProgress?: (progress: UploadTransferProgress) => void;
}

export class PlatformApi {
  private readonly client: PlatformFetchClient;
  private readonly rawFetch: typeof globalThis.fetch;
  private readonly baseUrl: string;

  constructor(
    client: PlatformFetchClient,
    options?: { rawFetch?: typeof globalThis.fetch; baseUrl?: string }
  ) {
    this.client = client;
    this.rawFetch = options?.rawFetch ?? globalThis.fetch.bind(globalThis);
    this.baseUrl = options?.baseUrl ?? 'http://localhost';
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

  async updateSpace(
    spaceId: string,
    body: UpdateSpaceRequest,
    signal?: AbortSignal
  ): Promise<Space> {
    const res = await this.client.PATCH('/api/v1/spaces/{spaceId}', {
      params: {
        path: { spaceId },
      },
      body,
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

  async listKnowledgeBases(
    spaceId: string,
    params: ListKnowledgeBasesParams = {},
    signal?: AbortSignal
  ): Promise<KnowledgeBaseListResponse> {
    const res = await this.client.GET('/api/v1/spaces/{spaceId}/knowledge-bases', {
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

  async createKnowledgeBase(
    spaceId: string,
    body: CreateKnowledgeBaseRequest,
    idempotencyKey?: string,
    signal?: AbortSignal
  ): Promise<KnowledgeBase> {
    const res = await this.client.POST('/api/v1/spaces/{spaceId}/knowledge-bases', {
      params: {
        path: { spaceId },
        header: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async getKnowledgeBase(knowledgeBaseId: string, signal?: AbortSignal): Promise<KnowledgeBase> {
    const res = await this.client.GET('/api/v1/knowledge-bases/{knowledgeBaseId}', {
      params: {
        path: { knowledgeBaseId },
      },
      signal,
    });
    return unwrap(res);
  }

  async updateKnowledgeBase(
    knowledgeBaseId: string,
    body: UpdateKnowledgeBaseRequest,
    signal?: AbortSignal
  ): Promise<KnowledgeBase> {
    const res = await this.client.PATCH('/api/v1/knowledge-bases/{knowledgeBaseId}', {
      params: {
        path: { knowledgeBaseId },
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async listResources(
    knowledgeBaseId: string,
    params: ListResourcesParams = {},
    signal?: AbortSignal
  ): Promise<ResourceListResponse> {
    const res = await this.client.GET('/api/v1/knowledge-bases/{knowledgeBaseId}/resources', {
      params: {
        path: { knowledgeBaseId },
        query: {
          type: params.type,
          status: params.status,
          includeArchived: params.includeArchived,
          q: params.q && params.q.trim().length > 0 ? params.q.trim() : undefined,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async registerResource(
    knowledgeBaseId: string,
    body: RegisterResourceRequest,
    idempotencyKey?: string,
    signal?: AbortSignal
  ): Promise<Resource> {
    const res = await this.client.POST('/api/v1/knowledge-bases/{knowledgeBaseId}/resources', {
      params: {
        path: { knowledgeBaseId },
        header: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async importWebPage(
    knowledgeBaseId: string,
    body: { url: string; displayName?: string } | { resourceId: string },
    idempotencyKey: string,
    signal?: AbortSignal
  ): Promise<Resource> {
    return unwrap(await this.client.POST('/api/v1/knowledge-bases/{knowledgeBaseId}/resources/web-import', {
      params: { path: { knowledgeBaseId }, header: { 'Idempotency-Key': idempotencyKey } },
      body,
      signal,
    }));
  }

  async uploadFileResource(
    knowledgeBaseId: string,
    options: UploadFileResourceOptions
  ): Promise<Resource> {
    const formData = new FormData();
    formData.append('file', options.file, options.file.name);
    if (options.resourceId && options.resourceId.trim().length > 0) {
      formData.append('resourceId', options.resourceId.trim());
    }
    if (options.displayName && options.displayName.trim().length > 0) {
      formData.append('displayName', options.displayName.trim());
    }
    if (options.sourceRevision && options.sourceRevision.trim().length > 0) {
      formData.append('sourceRevision', options.sourceRevision.trim());
    }

    const headers = new Headers();
    if (options.idempotencyKey && options.idempotencyKey.trim().length > 0) {
      headers.set('Idempotency-Key', options.idempotencyKey.trim());
    }

    const totalBytes = Number.isFinite(options.file.size) ? options.file.size : null;
    if (options.onUploadProgress) {
      options.onUploadProgress({
        loadedBytes: 0,
        totalBytes,
        percent: totalBytes && totalBytes > 0 ? 0 : null,
      });
    }

    const targetUrl = new URL(
      `/api/v1/knowledge-bases/${encodeURIComponent(knowledgeBaseId)}/resources/upload`,
      this.baseUrl
    ).toString();

    let response: Response;
    try {
      const uploadMeta: UploadMultipartMetadata = {
        file: options.file,
        fileName: options.file.name,
        sizeBytes: options.file.size,
        mediaType: options.file.type,
        resourceId:
          options.resourceId && options.resourceId.trim().length > 0
            ? options.resourceId.trim()
            : null,
        displayName:
          options.displayName && options.displayName.trim().length > 0
            ? options.displayName.trim()
            : null,
        sourceRevision:
          options.sourceRevision && options.sourceRevision.trim().length > 0
            ? options.sourceRevision.trim()
            : null,
      };
      const request = new Request(targetUrl, {
        method: 'POST',
        headers,
        body: 'multipart/form-data',
        signal: options.signal,
      });
      Object.defineProperty(request, '__ksMultipartUploadMeta', {
        value: uploadMeta,
        enumerable: false,
        configurable: true,
      });
      Object.defineProperty(request, '__ksMultipartFormData', {
        value: formData,
        enumerable: false,
        configurable: true,
      });
      response = await this.rawFetch(request);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      throw toPlatformApiError(err, 503);
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      throw toPlatformApiError(payload, response.status || 500);
    }

    if (options.onUploadProgress) {
      options.onUploadProgress({
        loadedBytes: totalBytes ?? 0,
        totalBytes,
        percent: totalBytes && totalBytes > 0 ? 100 : null,
      });
    }

    return payload as Resource;
  }

  async getResource(resourceId: string, signal?: AbortSignal): Promise<Resource> {
    const res = await this.client.GET('/api/v1/resources/{resourceId}', {
      params: {
        path: { resourceId },
      },
      signal,
    });
    return unwrap(res);
  }

  async updateResource(
    resourceId: string,
    body: UpdateResourceRequest,
    signal?: AbortSignal
  ): Promise<Resource> {
    const res = await this.client.PATCH('/api/v1/resources/{resourceId}', {
      params: {
        path: { resourceId },
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async deleteResource(resourceId: string, signal?: AbortSignal): Promise<Resource> {
    const res = await this.client.DELETE('/api/v1/resources/{resourceId}', {
      params: {
        path: { resourceId },
      },
      signal,
    });
    return unwrap(res);
  }

  async listResourceVersions(
    resourceId: string,
    params: PageParams = {},
    signal?: AbortSignal
  ): Promise<ResourceVersionListResponse> {
    const res = await this.client.GET('/api/v1/resources/{resourceId}/versions', {
      params: {
        path: { resourceId },
        query: {
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async refreshResource(
    resourceId: string,
    body?: RefreshResourceRequest,
    signal?: AbortSignal
  ): Promise<ResourceRefreshResponse> {
    const res = await this.client.POST('/api/v1/resources/{resourceId}/refresh', {
      params: {
        path: { resourceId },
      },
      body: body ?? {},
      signal,
    });
    return unwrap(res);
  }

  async listResourceRevisions(
    resourceId: string,
    params: ListResourceRevisionsParams = {},
    signal?: AbortSignal
  ): Promise<SourceRevisionListResponse> {
    const res = await this.client.GET('/api/v1/resources/{resourceId}/revisions', {
      params: {
        path: { resourceId },
        query: {
          branch: params.branch,
          commitPrefix: params.commitPrefix,
          since: params.since,
          until: params.until,
          offset: params.offset,
          limit: params.limit ?? 50,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async diffResourceVersions(
    resourceId: string,
    body: ResourceVersionDiffRequest = {},
    signal?: AbortSignal
  ): Promise<ResourceVersionDiffResponse> {
    const res = await this.client.POST('/api/v1/resources/{resourceId}/diff', {
      params: {
        path: { resourceId },
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async getResourceOutline(
    resourceId: string,
    params: GetResourceOutlineParams = {},
    signal?: AbortSignal
  ): Promise<ResourceOutlineResponse> {
    const res = await this.client.GET('/api/v1/resources/{resourceId}/outline', {
      params: {
        path: { resourceId },
        query: {
          path: params.path,
          revisionId: params.revisionId,
          maxDepth: params.maxDepth,
          limit: params.limit,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async readResourceContext(
    resourceId: string,
    body: ResourceContextReadRequest,
    signal?: AbortSignal
  ): Promise<ResourceContextReadResponse> {
    const res = await this.client.POST('/api/v1/resources/{resourceId}/context/read', {
      params: {
        path: { resourceId },
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async grepResourceText(
    resourceId: string,
    body: ResourceGrepRequest,
    signal?: AbortSignal
  ): Promise<ResourceGrepResponse> {
    const res = await this.client.POST('/api/v1/resources/{resourceId}/grep', {
      params: {
        path: { resourceId },
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async traceResourceCallGraph(
    resourceId: string,
    params: TraceResourceCallGraphParams,
    signal?: AbortSignal
  ): Promise<ResourceCallGraphResponse> {
    const res = await this.client.GET('/api/v1/resources/{resourceId}/call-graph', {
      params: {
        path: { resourceId },
        query: {
          symbol: params.symbol,
          revisionId: params.revisionId,
          direction: params.direction ?? 'both',
          maxDepth: params.maxDepth ?? 2,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async listSessions(params: ListSessionsParams = {}, signal?: AbortSignal): Promise<SessionListResponse> {
    const res = await this.client.GET('/api/v1/sessions', {
      params: {
        query: {
          spaceId: params.spaceId,
          status: params.status,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  async createSession(
    body: CreateSessionRequest,
    idempotencyKey?: string,
    signal?: AbortSignal
  ): Promise<Session> {
    const res = await this.client.POST('/api/v1/sessions', {
      params: {
        header: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async getSession(sessionId: string, signal?: AbortSignal): Promise<Session> {
    const res = await this.client.GET('/api/v1/sessions/{sessionId}', {
      params: {
        path: { sessionId },
      },
      signal,
    });
    return unwrap(res);
  }

  async updateSession(
    sessionId: string,
    body: UpdateSessionRequest,
    signal?: AbortSignal
  ): Promise<Session> {
    const res = await this.client.PATCH('/api/v1/sessions/{sessionId}', {
      params: {
        path: { sessionId },
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async listSessionTasks(
    sessionId: string,
    params: ListSessionTasksParams = {},
    signal?: AbortSignal
  ): Promise<TaskListResponse> {
    const res = await this.client.GET('/api/v1/sessions/{sessionId}/tasks', {
      params: {
        path: { sessionId },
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

  async listTasks(params: ListTasksParams = {}, signal?: AbortSignal): Promise<TaskListResponse> {
    const res = await this.client.GET('/api/v1/tasks', {
      params: {
        query: {
          spaceId: params.spaceId,
          sessionId: params.sessionId,
          operation: params.operation,
          status: params.status,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
        },
      },
      signal,
    });
    return unwrap(res);
  }

  /** POST /api/v1/tasks answers 202 Accepted with a QUEUED task; never a completed result. */
  async createTask(
    body: CreateTaskRequest,
    idempotencyKey?: string,
    signal?: AbortSignal
  ): Promise<Task> {
    const res = await this.client.POST('/api/v1/tasks', {
      params: {
        header: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
      body,
      signal,
    });
    return unwrap(res);
  }

  async getTask(taskId: string, signal?: AbortSignal): Promise<Task> {
    const res = await this.client.GET('/api/v1/tasks/{taskId}', {
      params: {
        path: { taskId },
      },
      signal,
    });
    return unwrap(res);
  }

  /**
   * Opens the SSE stream of a task (GET /api/v1/tasks/{taskId}/events) and returns the raw
   * streaming Response. Resume uses Last-Event-ID (and afterSeq when numeric).
   */
  async openTaskEventStream(
    taskId: string,
    options: OpenTaskEventStreamOptions = {}
  ): Promise<Response> {
    const target = new URL(`/api/v1/tasks/${encodeURIComponent(taskId)}/events`, this.baseUrl);
    if (typeof options.afterSeq === 'number' && Number.isInteger(options.afterSeq) && options.afterSeq >= 0) {
      target.searchParams.set('afterSeq', String(options.afterSeq));
    }
    const headers = new Headers({ Accept: 'text/event-stream' });
    if (options.lastEventId && options.lastEventId.trim().length > 0) {
      headers.set('Last-Event-ID', options.lastEventId.trim());
    }
    let response: Response;
    try {
      response = await this.rawFetch(
        new Request(target.toString(), { method: 'GET', headers, signal: options.signal })
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      throw toPlatformApiError(err, 503);
    }
    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      throw toPlatformApiError(payload, response.status || 500);
    }
    return response;
  }
}
