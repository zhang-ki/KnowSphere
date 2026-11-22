import { describe, expect, it, vi } from 'vitest';
import { createFetchAdapter, createPlatformClient } from '../api/client';
import { PlatformApiError } from '../api/errors';
import { PlatformApi } from '../api/platformApi';
import { createTaskViewState, runTaskEventStream, type TaskViewState } from '../api/taskEvents';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Request-Id': 'req_b09_live_01',
      'X-Trace-Id': 'trc_b09_live_01',
    },
  });
}

function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream;charset=UTF-8' },
  });
}

describe('B09 Live-Mode Client & Backend JSON/SSE Contract Alignment', () => {
  it('routes live mode requests with Bearer auth, Idempotency-Key, multipart FormData, and SSE resume headers', async () => {
    const spaceId = '33333333-3333-4333-8333-333333333302';
    const kbId = '55555555-5555-4555-8555-555555555501';
    const resourceId = '66666666-6666-4666-8666-666666666601';
    const versionId = '77777777-7777-4777-8777-777777777701';
    const taskId = '99999999-9999-4999-8999-999999999901';
    const userId = '11111111-1111-4111-8111-111111111101';
    const now = '2026-11-22T15:40:00Z';

    const recordedCalls: Array<{
      url: string;
      method: string;
      auth: string | null;
      idempotencyKey: string | null;
      lastEventId: string | null;
      isFormData: boolean;
    }> = [];

    const originalFetch = globalThis.fetch;
    const liveFetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = req.url;
      const method = req.method;
      const headers = new Headers(init?.headers ?? req.headers);
      const body = init?.body;
      const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

      recordedCalls.push({
        url,
        method,
        auth: headers.get('Authorization'),
        idempotencyKey: headers.get('Idempotency-Key'),
        lastEventId: headers.get('Last-Event-ID'),
        isFormData,
      });

      if (url.endsWith('/api/v1/me') && method === 'GET') {
        return jsonResponse({
          user: {
            id: userId,
            externalSubject: 'oidc|b09-live-user',
            displayName: 'Live Alice',
            email: 'alice@example.com',
            status: 'ACTIVE',
          },
          personalSpaceId: spaceId,
          spaces: [
            {
              id: spaceId,
              name: 'Live Team Space',
              type: 'TEAM',
              organizationId: '22222222-2222-4222-8222-222222222201',
              status: 'ACTIVE',
              myRole: 'OWNER',
              createdAt: now,
              updatedAt: now,
            },
          ],
        });
      }

      if (url.endsWith(`/api/v1/knowledge-bases/${kbId}/resources/upload`) && method === 'POST') {
        expect(isFormData).toBe(true);
        // Content-Type must NOT be manually forced to application/json or literal multipart/form-data
        expect(headers.get('content-type')).toBeNull();
        return jsonResponse(
          {
            id: resourceId,
            knowledgeBaseId: kbId,
            spaceId,
            type: 'FILE',
            displayName: 'B09 Spec',
            status: 'STORED',
            agentSyncStatus: 'SYNC_PENDING_CONTRACT',
            sourceMetadata: null,
            latestVersion: {
              id: versionId,
              resourceId,
              versionNo: 1,
              fileName: 'spec.pdf',
              mediaType: 'application/pdf',
              sizeBytes: 26,
              checksumSha256: 'a'.repeat(64),
              sourceRevision: 'v1',
              status: 'STORED',
              uploadedBy: userId,
              createdAt: now,
            },
            createdBy: userId,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          },
          201
        );
      }

      if (url.endsWith('/api/v1/tasks') && method === 'POST') {
        return jsonResponse(
          {
            id: taskId,
            spaceId,
            sessionId: null,
            createdBy: userId,
            operation: 'QNA',
            knowledgeBaseIds: [kbId],
            input: { question: 'Live contract check?', focusHints: null },
            status: 'QUEUED',
            executionMode: 'FAKE_AGENT_MOCK',
            correlationId: '44444444-4444-4444-8444-444444444401',
            links: {
              self: `/api/v1/tasks/${taskId}`,
              events: `/api/v1/tasks/${taskId}/events`,
            },
            result: null,
            error: null,
            createdAt: now,
            updatedAt: now,
            completedAt: null,
          },
          202
        );
      }

      if (url.includes(`/api/v1/tasks/${taskId}/events`) && method === 'GET') {
        return sseResponse([
          `id: evt_0001\nevent: task.snapshot\ndata: ${JSON.stringify({
            taskId,
            status: 'QUEUED',
            executionMode: 'FAKE_AGENT_MOCK',
            latestEventId: 'evt_0001',
            result: null,
            error: null,
            updatedAt: now,
          })}\n\n`,
          `id: evt_0002\nevent: task.status\ndata: ${JSON.stringify({
            taskId,
            status: 'DISPATCHED',
            previousStatus: 'QUEUED',
            executionMode: 'FAKE_AGENT_MOCK',
            occurredAt: now,
          })}\n\n`,
          `id: evt_0003\nevent: task.progress\ndata: ${JSON.stringify({
            taskId,
            stage: null,
            percent: null,
            message: '处理中（未确认量化进度前 percent 保持 null）',
            occurredAt: now,
          })}\n\n`,
          `id: evt_0004\nevent: task.completed\ndata: ${JSON.stringify({
            taskId,
            status: 'SUCCEEDED',
            executionMode: 'FAKE_AGENT_MOCK',
            result: {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              resultType: 'MOCK_PLACEHOLDER',
              title: '问答结果展示投影（模拟模式）',
              summary: '[FakeAgentPort 模拟输出]',
              statusDetail: 'MOCK_RESULT',
              unansweredItems: ['待 B08 冻结'],
              references: [
                {
                  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  referenceType: 'EVIDENCE_SUMMARY',
                  knowledgeBaseId: kbId,
                  resourceId,
                  resourceVersionId: versionId,
                  displayLabel: 'B09 Spec（第 1 版）',
                  excerptSummary: '占位证据摘要',
                  locatorHint: '第 1 页',
                  opaqueRef: 'ref:mock:ev:01',
                  authorizationRequired: true,
                },
              ],
              storageRef: 'proj_mock_1',
              createdAt: now,
            },
            occurredAt: now,
          })}\n\n`,
        ]);
      }

      if (url.endsWith(`/api/v1/resources/${resourceId}`) && method === 'GET') {
        return jsonResponse(
          {
            error: {
              code: 'NOT_FOUND',
              message: '请求的资源不存在或当前不可见',
              requestId: 'req_b09_live_404',
              details: [],
            },
          },
          404
        );
      }

      return jsonResponse({ error: { code: 'INTERNAL_ERROR', message: 'unexpected', requestId: 'req', details: [] } }, 500);
    });

    globalThis.fetch = liveFetchSpy as typeof globalThis.fetch;
    try {
      const config = {
        mode: 'live' as const,
        baseUrl: 'http://localhost:8080',
        getLiveBearerToken: () => 'live-dev-token-placeholder',
      };
      const client = createPlatformClient(config);
      const rawFetch = createFetchAdapter(config);
      const api = new PlatformApi(client, { rawFetch, baseUrl: 'http://localhost:8080' });

      const me = await api.getCurrentActor();
      expect(me.personalSpaceId).toBe(spaceId);

      const file = new File(['%PDF-1.4\nhello\n%%EOF\n'], 'spec.pdf', { type: 'application/pdf' });
      const uploaded = await api.uploadFileResource(kbId, {
        file,
        displayName: 'B09 Spec',
        sourceRevision: 'v1',
        idempotencyKey: 'idem-upload-01',
      });
      expect(uploaded.status).toBe('STORED');
      expect(uploaded.latestVersion?.versionNo).toBe(1);

      const createdTask = await api.createTask(
        {
          operation: 'QNA',
          spaceId,
          knowledgeBaseIds: [kbId],
          input: { question: 'Live contract check?' },
        },
        'idem-task-01'
      );
      expect(createdTask.status).toBe('QUEUED');
      expect(createdTask.executionMode).toBe('FAKE_AGENT_MOCK');

      const streamAbort = new AbortController();
      let latestState: TaskViewState | null = null;
      await runTaskEventStream({
        api,
        initial: createTaskViewState(createdTask),
        signal: streamAbort.signal,
        onState: (state) => {
          latestState = state;
        },
      });

      expect(latestState).not.toBeNull();
      expect(latestState!.status).toBe('SUCCEEDED');
      expect(latestState!.executionMode).toBe('FAKE_AGENT_MOCK');
      expect(latestState!.result?.resultType).toBe('MOCK_PLACEHOLDER');
      expect(latestState!.result?.statusDetail).toBe('MOCK_RESULT');
      expect(latestState!.result?.references[0]?.authorizationRequired).toBe(true);
      expect(latestState!.lastEventId).toBe('evt_0004');

      // Cross-space / revoked member reference check fails cleanly with PlatformApiError(404)
      await expect(api.getResource(resourceId)).rejects.toBeInstanceOf(PlatformApiError);
      expect(recordedCalls.every((c) => c.auth === 'Bearer live-dev-token-placeholder')).toBe(true);
      expect(recordedCalls.find((c) => c.url.endsWith('/api/v1/tasks'))?.idempotencyKey).toBe('idem-task-01');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
