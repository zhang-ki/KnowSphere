import { describe, expect, it } from 'vitest';
import { createPlatformClient } from '../client';
import { isAbortError, PlatformApiError } from '../errors';
import { MAX_UPLOAD_SIZE_BYTES, type MockPersonaId, MockPlatformStore } from '../mockServer';
import { PlatformApi } from '../platformApi';
import {
  applyTaskFrame,
  applyTaskSnapshot,
  createTaskViewState,
  parseEventSeq,
  runTaskEventStream,
  SseParser,
  toTaskSseFrame,
} from '../taskEvents';

function setupMockApi(initialPersona: MockPersonaId = 'alice') {
  let persona = initialPersona;
  const store = new MockPlatformStore();
  const mockFetch = store.createFetch({ getPersona: () => persona });
  const client = createPlatformClient({
    mode: 'mock',
    mockFetch,
  });
  const api = new PlatformApi(client, { rawFetch: mockFetch });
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

  it('supports KnowledgeBase CRUD, empty states, Resource registration, File upload (413/415), versions, archive, and softDelete', async () => {
    const { api, setPersona } = setupMockApi('alice');

    // Empty knowledge bases in Alice's personal space 3301
    const emptyKbs = await api.listKnowledgeBases('33333333-3333-4333-8333-333333333301');
    expect(emptyKbs).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });

    // Empty resources in KB 5502
    const emptyRes = await api.listResources('55555555-5555-4555-8555-555555555502');
    expect(emptyRes).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });

    // Create KB with Idempotency-Key
    const kb = await api.createKnowledgeBase(
      '33333333-3333-4333-8333-333333333301',
      { name: '个人研发笔记库', description: '收录个人技术资料与参考网页' },
      'idem-kb-personal-1'
    );
    expect(kb.name).toBe('个人研发笔记库');
    expect(kb.status).toBe('ACTIVE');

    // Register WEB_PAGE and GIT_REPOSITORY resources
    const webRes = await api.registerResource(
      kb.id,
      {
        type: 'WEB_PAGE',
        displayName: 'OpenAPI 3.0 规范参考',
        source: { url: 'https://spec.openapis.org/oas/v3.0.3' },
      },
      'idem-reg-web-1'
    );
    expect(webRes.type).toBe('WEB_PAGE');
    expect(webRes.status).toBe('REGISTERED');
    expect(webRes.sourceMetadata?.registrationMode).toBe('METADATA_ONLY');

    const gitRes = await api.registerResource(
      kb.id,
      {
        type: 'GIT_REPOSITORY',
        displayName: '示例工程仓库',
        source: {
          repositoryUrl: 'https://example.org/team/sample-repo.git',
          branch: 'main',
          revisionHint: 'v2.0.0',
        },
      },
      'idem-reg-git-1'
    );
    expect(gitRes.type).toBe('GIT_REPOSITORY');
    expect(gitRes.sourceMetadata?.branch).toBe('main');

    // Reject credential embedded in repositoryUrl (400 INVALID_ARGUMENT)
    await expect(
      api.registerResource(kb.id, {
        type: 'GIT_REPOSITORY',
        displayName: '带内嵌密码的违规仓库',
        source: {
          repositoryUrl: 'https://user:password123@example.org/private.git',
        },
      })
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_ARGUMENT' });

    // Upload valid PDF file (v1) and append version (v2)
    const progressEvents: number[] = [];
    const fileV1 = new File(['%PDF-1.4 sample content v1'], '架构设计-v1.pdf', {
      type: 'application/pdf',
    });
    const uploadedV1 = await api.uploadFileResource(kb.id, {
      file: fileV1,
      displayName: '架构设计白皮书',
      sourceRevision: 'rev-1',
      idempotencyKey: 'idem-upload-v1',
      onUploadProgress: (p) => {
        if (p.percent !== null) {
          progressEvents.push(p.percent);
        }
      },
    });
    expect(uploadedV1.type).toBe('FILE');
    expect(uploadedV1.status).toBe('STORED');
    expect(uploadedV1.agentSyncStatus).toBe('SYNC_PENDING_CONTRACT');
    expect(uploadedV1.latestVersion?.versionNo).toBe(1);
    expect(uploadedV1.latestVersion?.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(progressEvents).toEqual([0, 100]);

    // Cross-format append (.md onto .pdf) must be rejected with 422 INVALID_STATE
    const crossFormatV2 = new File(['# Updated markdown notes v2'], '架构设计-v2.md', {
      type: 'text/markdown',
    });
    await expect(
      api.uploadFileResource(kb.id, {
        file: crossFormatV2,
        resourceId: uploadedV1.id,
        sourceRevision: 'rev-2-bad',
      })
    ).rejects.toMatchObject({
      status: 422,
      code: 'INVALID_STATE',
    });

    const fileV2 = new File(['%PDF-1.7 updated architecture v2'], '架构设计-v2.pdf', {
      type: 'application/pdf',
    });
    const uploadedV2 = await api.uploadFileResource(kb.id, {
      file: fileV2,
      resourceId: uploadedV1.id,
      sourceRevision: 'rev-2',
    });
    expect(uploadedV2.id).toBe(uploadedV1.id);
    expect(uploadedV2.latestVersion?.versionNo).toBe(2);

    const versions = await api.listResourceVersions(uploadedV1.id);
    expect(versions.total).toBe(2);
    expect(versions.items[0]?.versionNo).toBe(2);
    expect(versions.items[1]?.versionNo).toBe(1);

    // Reject unsupported extension (.exe) -> 415 UNSUPPORTED_MEDIA_TYPE
    const badExtFile = new File(['MZ-binary'], 'installer.exe', {
      type: 'application/octet-stream',
    });
    await expect(
      api.uploadFileResource(kb.id, { file: badExtFile })
    ).rejects.toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });

    // Reject oversized file (> 100 MiB) -> 413 PAYLOAD_TOO_LARGE
    const oversizedFile = new File(['oversized'], 'huge-dataset.pdf', {
      type: 'application/pdf',
    });
    Object.defineProperty(oversizedFile, 'size', {
      value: MAX_UPLOAD_SIZE_BYTES + 1024,
    });
    await expect(
      api.uploadFileResource(kb.id, { file: oversizedFile })
    ).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });

    // Archive resource via PATCH, then restore, then softDelete via DELETE
    const archived = await api.updateResource(uploadedV1.id, { status: 'ARCHIVED' });
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.archivedAt).toBeTruthy();

    // Appending version to ARCHIVED resource returns 422 INVALID_STATE
    await expect(
      api.uploadFileResource(kb.id, {
        file: fileV1,
        resourceId: uploadedV1.id,
      })
    ).rejects.toMatchObject({ status: 422, code: 'INVALID_STATE' });

    const restored = await api.updateResource(uploadedV1.id, { status: 'STORED' });
    expect(restored.status).toBe('STORED');
    expect(restored.archivedAt).toBeNull();

    const deleted = await api.deleteResource(uploadedV1.id);
    expect(deleted.status).toBe('DELETED');
    expect(deleted.deletedAt).toBeTruthy();

    // Updating a DELETED resource returns 422 INVALID_STATE
    await expect(
      api.updateResource(uploadedV1.id, { displayName: '不可修改已删除资源' })
    ).rejects.toMatchObject({ status: 422, code: 'INVALID_STATE' });

    // Carol (VIEWER in Space 3303 / KB 5504) can read KB & resources but gets 403 FORBIDDEN on write
    setPersona('carol');
    const readonlyKbs = await api.listKnowledgeBases('33333333-3333-4333-8333-333333333303');
    expect(readonlyKbs.total).toBe(1);

    await expect(
      api.createKnowledgeBase('33333333-3333-4333-8333-333333333303', {
        name: 'VIEWER 越权创建知识库',
      })
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await expect(
      api.registerResource('55555555-5555-4555-8555-555555555504', {
        type: 'WEB_PAGE',
        displayName: 'VIEWER 越权登记网页',
        source: { url: 'https://example.org/viewer-Attempt' },
      })
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await expect(
      api.uploadFileResource('55555555-5555-4555-8555-555555555504', {
        file: fileV1,
      })
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await expect(
      api.deleteResource('66666666-6666-4666-8666-666666666607')
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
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

  it('supports Sessions & Tasks CRUD, Idempotency-Key (409), ARCHIVED KB (422), and VIEWER RBAC (403)', async () => {
    const { api, setPersona } = setupMockApi('alice');

    // Empty sessions & empty tasks in Alice personal space 3301
    expect(await api.listSessions({ spaceId: '33333333-3333-4333-8333-333333333301' })).toEqual({
      items: [],
      page: 1,
      pageSize: 20,
      total: 0,
    });
    expect(await api.listTasks({ spaceId: '33333333-3333-4333-8333-333333333301' })).toEqual({
      items: [],
      page: 1,
      pageSize: 20,
      total: 0,
    });

    // Create session with Idempotency-Key replay & 409 conflict
    const session = await api.createSession(
      { spaceId: '33333333-3333-4333-8333-333333333302', title: 'B06 研判测试会话' },
      'idem-session-b06-1'
    );
    const replaySession = await api.createSession(
      { spaceId: '33333333-3333-4333-8333-333333333302', title: 'B06 研判测试会话' },
      'idem-session-b06-1'
    );
    expect(replaySession.id).toBe(session.id);

    await expect(
      api.createSession(
        { spaceId: '33333333-3333-4333-8333-333333333302', title: '不同标题冲突' },
        'idem-session-b06-1'
      )
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    // Create task returns 202 QUEUED with FAKE_AGENT_MOCK and null result
    const queued = await api.createTask(
      {
        operation: 'QNA',
        spaceId: '33333333-3333-4333-8333-333333333302',
        knowledgeBaseIds: ['55555555-5555-4555-8555-555555555501'],
        sessionId: session.id,
        input: { question: '2026 年市场规模预计增速是多少？', focusHints: ['市场规模'] },
      },
      'idem-task-b06-1'
    );
    expect(queued.status).toBe('QUEUED');
    expect(queued.executionMode).toBe('FAKE_AGENT_MOCK');
    expect(queued.result).toBeNull();

    // Idempotent replay vs 409 conflict
    const replayedTask = await api.createTask(
      {
        operation: 'QNA',
        spaceId: '33333333-3333-4333-8333-333333333302',
        knowledgeBaseIds: ['55555555-5555-4555-8555-555555555501'],
        sessionId: session.id,
        input: { question: '2026 年市场规模预计增速是多少？', focusHints: ['市场规模'] },
      },
      'idem-task-b06-1'
    );
    expect(replayedTask.id).toBe(queued.id);

    await expect(
      api.createTask(
        {
          operation: 'INVESTIGATION',
          spaceId: '33333333-3333-4333-8333-333333333302',
          knowledgeBaseIds: ['55555555-5555-4555-8555-555555555501'],
          sessionId: session.id,
          input: { question: '2026 年市场规模预计增速是多少？' },
        },
        'idem-task-b06-1'
      )
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    // Archived KB 5503 -> 422 INVALID_STATE
    await expect(
      api.createTask({
        operation: 'QNA',
        spaceId: '33333333-3333-4333-8333-333333333302',
        knowledgeBaseIds: ['55555555-5555-4555-8555-555555555503'],
        input: { question: '尝试查询已归档知识库' },
      })
    ).rejects.toMatchObject({ status: 422, code: 'INVALID_STATE' });

    // Carol (VIEWER in Space 3303) can list sessions/tasks but receives 403 FORBIDDEN on create
    setPersona('carol');
    const readonlySessions = await api.listSessions({
      spaceId: '33333333-3333-4333-8333-333333333303',
    });
    expect(readonlySessions.total).toBe(1);

    await expect(
      api.createSession({
        spaceId: '33333333-3333-4333-8333-333333333303',
        title: 'VIEWER 越权建会话',
      })
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await expect(
      api.createTask({
        operation: 'QNA',
        spaceId: '33333333-3333-4333-8333-333333333303',
        knowledgeBaseIds: ['55555555-5555-4555-8555-555555555504'],
        input: { question: 'VIEWER 越权发起任务' },
      })
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('streams SSE events with Last-Event-ID resume, snapshot fallback recovery, and terminal-state immutability', async () => {
    const { api, store } = setupMockApi('alice');

    // 1. Parse split CRLF SSE chunks cleanly
    const parser = new SseParser();
    const framesA = parser.push('id: evt_0001\r\nevent: task.snapshot\r');
    expect(framesA).toEqual([]);
    const framesB = parser.push('\ndata: {"taskId":"t1"}\r\n\r\n');
    expect(framesB).toEqual([
      { id: 'evt_0001', event: 'task.snapshot', data: '{"taskId":"t1"}' },
    ]);
    expect(parseEventSeq('evt_0004')).toBe(4);

    // 2. Last-Event-ID replay on seeded task 9902
    const replayResp = await api.openTaskEventStream('99999999-9999-4999-8999-999999999902', {
      lastEventId: 'evt_0003',
    });
    const replayText = await replayResp.text();
    const replayedFrames = new SseParser()
      .push(replayText)
      .map(toTaskSseFrame)
      .filter((f): f is NonNullable<typeof f> => f !== null);
    expect(replayedFrames.map((f) => `${f.id}:${f.event}`)).toEqual([
      'evt_0004:task.progress',
      'evt_0005:task.completed',
    ]);

    // 3. Disconnected stream recovers via GET /tasks/{id} snapshot & resumes with Last-Event-ID
    store.sseMaxFramesPerConnection = 2;
    const runningTask = await api.getTask('99999999-9999-4999-8999-999999999904');
    const initialRunningView = createTaskViewState({ ...runningTask, status: 'QUEUED' });
    const connections: string[] = [];
    const states: string[] = [];

    const controller = new AbortController();
    const streamPromise = runTaskEventStream({
      api,
      initial: initialRunningView,
      signal: controller.signal,
      backoffMs: () => 5,
      onConnection: (c) => connections.push(c),
      onState: (s) => {
        states.push(`${s.status}@${s.lastEventSeq}`);
        if (s.status === 'RUNNING' && s.lastEventSeq >= 2) {
          // Advance task to terminal while client reconnects with Last-Event-ID
          store.advanceTaskToTerminal('99999999-9999-4999-8999-999999999904');
        }
      },
    });

    const finalState = await streamPromise;
    expect(finalState.status).toBe('SUCCEEDED');
    expect(finalState.result?.resultType).toBe('MOCK_PLACEHOLDER');
    expect(connections).toContain('reconnecting');
    expect(connections[connections.length - 1]).toBe('closed');
    expect(states.some((s) => s.startsWith('RUNNING'))).toBe(true);

    // 4. Monotonic & terminal immutability guard: stale/late events NEVER regress SUCCEEDED or FAILED
    const staleStatusFrame = toTaskSseFrame({
      id: 'evt_0003',
      event: 'task.status',
      data: JSON.stringify({
        taskId: finalState.taskId,
        status: 'RUNNING',
        previousStatus: 'DISPATCHED',
        executionMode: 'FAKE_AGENT_MOCK',
        occurredAt: '2026-11-22T12:00:00Z',
      }),
    });
    const lateFailFrame = toTaskSseFrame({
      id: 'evt_0099',
      event: 'task.failed',
      data: JSON.stringify({
        taskId: finalState.taskId,
        status: 'FAILED',
        executionMode: 'FAKE_AGENT_MOCK',
        error: {
          code: 'INTERNAL_ERROR',
          message: 'late failure',
          retryable: false,
          occurredAt: '2026-11-22T12:05:00Z',
        },
        occurredAt: '2026-11-22T12:05:00Z',
      }),
    });
    expect(staleStatusFrame).not.toBeNull();
    expect(lateFailFrame).not.toBeNull();

    const afterStale = applyTaskFrame(finalState, staleStatusFrame!);
    expect(afterStale).toBe(finalState);
    const afterLateFail = applyTaskFrame(finalState, lateFailFrame!);
    expect(afterLateFail).toBe(finalState);

    const regressedSnapshot = applyTaskSnapshot(finalState, {
      ...runningTask,
      status: 'QUEUED',
      result: null,
    });
    expect(regressedSnapshot).toBe(finalState);
  });
});
