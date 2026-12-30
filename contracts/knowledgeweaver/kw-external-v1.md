# KnowSphere ↔ KnowledgeWeaver Integration Contract (`kw-external-v1`)

- **Contract Version**: `kw-external-v1`
- **Status**: `CONFIRMED_BOTH`
- **Scope**: Asynchronous RabbitMQ + Synchronous Local HTTP Proxy integration between KnowSphere (Java / Spring Boot) and KnowledgeWeaver (Python / FastAPI + `LocalProduct`), including 13 native Function Calling tools, GitHub repository source sync & refresh, `SourceRevision` history, 5-layer version diff & impact analysis, and outline/context/grep/call-graph inspection.

## 1. RabbitMQ Topology

- **Exchange**: `knowsphere.agent.exchange` (`topic`, durable)
- **Command Queue (KnowSphere → KnowledgeWeaver)**: `kw.commands` (bound to `kw.command.#`)
  - Routing key for task dispatch: `kw.command.task.dispatch` (`logicalType: TASK_DISPATCHED` or `PLATFORM_TASK_SUBMITTED`)
  - Routing key for resource sync/lifecycle: `kw.command.resource.sync`
    - `logicalType: RESOURCE_UPLOADED` (controlled `FILE` upload sync)
    - `logicalType: GIT_REPOSITORY_SYNC` (GitHub `GIT_REPOSITORY` registration & initial sync)
    - `logicalType: GIT_REPOSITORY_REFRESH` (GitHub `GIT_REPOSITORY` async incremental refresh)
    - `logicalType: RESOURCE_DELETED` (logical deletion for both `FILE` and `GIT_REPOSITORY`)
- **Event Queue (KnowledgeWeaver → KnowSphere)**: `knowsphere.agent.events` (bound to `kw.event.#`)
  - Task routing keys: `kw.event.task.running`, `kw.event.task.completed`, `kw.event.task.failed`
  - Resource sync routing keys: `kw.event.resource.synced` (`kind: RESOURCE_SYNCED | RESOURCE_SYNC_FAILED`)
- **Dead-Letter Exchange / Queue**: `knowsphere.agent.dlx` → `knowsphere.agent.dlq`

## 2. Tenant / Space Isolation & Resource Mapping

- Every KnowSphere `spaceId` (UUID) maps 1:1 to KnowledgeWeaver `corpus_id` as the normalized lowercase UUID (`str(UUID(spaceId))`); non-UUID test identifiers map deterministically via `uuid5(NAMESPACE_URL, "knowsphere:space:" + spaceId)` so `corpus_id` always satisfies KnowledgeWeaver's `KW_CORPUS_ID` and `QueryContext.corpus_id` UUID contract.
- KnowledgeWeaver enforces `corpus_id` isolation across PostgreSQL and Qdrant queries; personal and team spaces never share a `corpus_id`. In single-corpus local mode, requests whose `corpus_id` does not match the instance's configured corpus are rejected (`MISSING_REFERENCE`) rather than silently falling back; in multi-corpus joint mode (`KW_MULTI_CORPUS=true`), each space's `corpus_id` is isolated independently in PostgreSQL/Qdrant, and requests for any non-existent `corpus_id` are still rejected (`404 MISSING_REFERENCE`) without falling back.
- KnowSphere `knowledgeBaseIds` and KnowledgeWeaver `source_ids` belong to separate domains and are bridged through:
  1. The persistent source mapping store (`KW_KS_SOURCE_MAP_PATH`, default `<KW_SYNC_STAGING_ROOT>/ks_source_map.json`), updated whenever `RESOURCE_UPLOADED`, `GIT_REPOSITORY_SYNC`, `GIT_REPOSITORY_REFRESH`, or `RESOURCE_DELETED` completes.
  2. KnowSphere's persisted `resources.external_source_id` (updated from `RESOURCE_SYNCED` events and synchronous HTTP sync/refresh responses). On task dispatch (`PLATFORM_TASK_SUBMITTED` / `TASK_DISPATCHED`), KnowSphere sets `requireActiveResourceScope: true`, continues sending `knowledgeBaseIdsJson` (fail-closed scope), AND enriches `opaquePayloadJson` with `activeResourceIds` (authoritative active non-archived, non-deleted, non-bookmark resource UUIDs, including `[]` when none are active), `kwSourceIds` (including `[]`), and `sourceMetadataByKwId` (`{kwSourceId -> {knowledgeBaseId, resourceId, displayName}}`). If resolving active resources fails in KnowSphere, outbox publication NACKs without dispatching to RabbitMQ so outbox retry re-computes fresh scope after recovery. As defense-in-depth, when `requireActiveResourceScope` is `true` and `activeResourceIds` is absent, KnowledgeWeaver's bridge fails the task as retryable (`SCOPE_UNAVAILABLE`) without falling back to `source_map` or launching an investigation. When `activeResourceIds` is present, the restriction applies to every source, including `kwSourceIds` and explicit `sourceIds`. The bridge checks the supplied `sourceMetadataByKwId` or, if absent for a source, its local mapping for this corpus. The resource must be active and its KB must be among any requested KBs. Unmapped IDs are excluded. An empty active list yields `INSUFFICIENT` without calling the investigation API. Without an active-scope requirement or active list, legacy direct-source commands retain their previous behavior.
  3. When a session follow-up switches knowledge bases compared to prior succeeded turns (or exceeds the scan window with a rolling summary), KnowSphere emits `scopeChanged: true` in `opaquePayloadJson`. KnowledgeWeaver still allows Turn 1 tool planning to resolve pronouns/references from `conversationHistory` / `conversationSummary`, then strips session memory during synthesis and performs a clean-context grounding verification pass so facts outside the current scope cannot leak into answers or citations.
- On all task commands (`PLATFORM_TASK_SUBMITTED` and `TASK_DISPATCHED`), either explicit `sourceIds` or a valid non-empty UUID array in `knowledgeBaseIds` / `knowledgeBaseIdsJson` is required; if KB scope is missing, empty (`[]`), malformed JSON, non-array, or contains non-UUID entries, the bridge fails closed (`ValueError` → `nack(requeue=False)` → `knowsphere.agent.dlq`) and never degrades to a full-space search. If selected valid KB(s) have zero synced KW sources, the bridge returns `COMPLETED / INSUFFICIENT` rather than falling back to a full-space search.
- **Controlled File Access**: No permanent URLs, S3 credentials, or arbitrary host paths are sent over RabbitMQ. On supported `FILE` uploads in external agent mode, KnowSphere emits a `RESOURCE_UPLOADED` outbox message (`payloadRef: /api/v1/internal/spaces/<spaceId>/resources/<resourceId>/versions/<versionId>/content`, plus `knowledgeBaseId`/`checksumSha256`/`fileName`). The bridge fetches bytes from KnowSphere's token-protected internal endpoint (`X-KS-Internal-Token`), verifies SHA-256, stages inside `KW_ALLOWED_ROOTS`, and registers/ingests under `corpus_id = corpus_id_for_space(spaceId)`.
- **ZIP uploads**: The bridge stages supported Python and text members (`.py`, `.md`, `.markdown`, `.txt`, `.html`) with their archive-relative paths and a stable source folder across versions. An invalid archive or an archive without supported members produces `RESOURCE_SYNC_FAILED`.
- **GitHub repository scope**: KnowSphere imports and refreshes public GitHub repositories over anonymous Git. The command carries the repository URL and ref. KnowledgeWeaver's standalone private repository configuration is independent of KnowSphere.
- **Web page snapshots**: A deliberately imported public page uses the same `RESOURCE_UPLOADED` / `RESOURCE_DELETED` protocol as file resources. The upload points to KnowSphere's protected, checksummed HTML snapshot. KnowSphere retains the original URL. Bookmarks remain metadata-only.

## 3. Command Envelopes (`PlatformMessageEnvelope`, KnowSphere → KnowledgeWeaver)

### 3.1 Task Dispatch (`kw.command.task.dispatch`)

```json
{
  "schemaVersion": "ks-platform-msg-v1",
  "contractStatus": "CONFIRMED_BOTH",
  "messageId": "outbox:<uuid>",
  "outboxMessageId": "<uuid>",
  "taskId": "<uuid>",
  "spaceId": "<uuid>",
  "logicalType": "PLATFORM_TASK_SUBMITTED",
  "traceId": "<trace-id>",
  "correlationId": "<uuid>",
  "payloadRef": "task:<uuid>",
  "opaquePayloadJson": "{\"operation\":\"INVESTIGATION\",\"question\":\"...\",\"knowledgeBaseIdsJson\":\"[\\\"<kb-uuid>\\\"]\",\"kwSourceIds\":[\"<kw-source-uuid>\"],\"sourceMetadataByKwId\":{\"<kw-source-uuid>\":{\"knowledgeBaseId\":\"<kb-uuid>\",\"resourceId\":\"<res-uuid>\",\"displayName\":\"repo\"}}}",
  "createdAt": "2026-12-08T03:00:00Z"
}
```

### 3.2 GitHub Repository Sync / Refresh (`kw.command.resource.sync`)

- `logicalType: "GIT_REPOSITORY_SYNC"` `opaquePayloadJson`:
  ```json
  {
    "resourceId": "<uuid>",
    "knowledgeBaseId": "<uuid>",
    "spaceId": "<uuid>",
    "displayName": "owner-repo",
    "repoUrl": "https://github.com/owner/repo",
    "refKind": "branch",
    "refName": "main",
    "kind": "python_repo",
    "isPrivate": false
  }
  ```
- `logicalType: "GIT_REPOSITORY_REFRESH"` `opaquePayloadJson`:
  ```json
  {
    "resourceId": "<uuid>",
    "knowledgeBaseId": "<uuid>",
    "spaceId": "<uuid>",
    "displayName": "owner-repo",
    "repoUrl": "https://github.com/owner/repo",
    "refKind": "branch",
    "refName": "main",
    "kwSourceId": "<kw-source-uuid-or-null>",
    "isPrivate": false,
    "strict": false,
    "retryFailed": false
  }
  ```
- `logicalType: "RESOURCE_DELETED"` `opaquePayloadJson`:
  ```json
  {
    "resourceId": "<uuid>",
    "knowledgeBaseId": "<uuid>",
    "spaceId": "<uuid>",
    "displayName": "owner-repo",
    "kwSourceId": "<kw-source-uuid-or-null>"
  }
  ```

## 4. Event Envelopes (`InboundAgentMessage`, KnowledgeWeaver → KnowSphere)

### 4.1 Task Lifecycle Events (`kw.event.task.running | completed | failed`)

```json
{
  "messageId": "kw-evt:<uuid>:<kind>",
  "taskId": "<uuid>",
  "kind": "RUNNING | COMPLETED | FAILED",
  "traceId": "<trace-id>",
  "resultDraft": {
    "id": "<uuid>",
    "resultType": "ANSWER_SUMMARY",
    "title": "KnowledgeWeaver Investigation",
    "summary": "...",
    "statusDetail": "ANSWERED | INSUFFICIENT | CONFLICTED",
    "unansweredItems": [],
    "references": [
      {
        "id": "<uuid>",
        "referenceType": "EVIDENCE_SUMMARY",
        "knowledgeBaseId": "<kb-uuid-or-null>",
        "resourceId": "<res-uuid-or-null>",
        "resourceVersionId": "<ks-file-version-uuid-or-null>",
        "displayLabel": "Source display name",
        "excerptSummary": "...",
        "locatorHint": "app/auth.py#L10-L18@a1b2c3d",
        "opaqueRef": "kw:evidence:<generation_id>:<evidence_id>",
        "authorizationRequired": true,
        "isHistorical": true,
        "sourceRevisionId": "<kw-revision-id>",
        "commitSha": "<40-char-sha>"
      }
    ],
    "toolTraces": [
      {
        "step": 1,
        "turn": 1,
        "toolName": "diff_versions",
        "arguments": { "source_id": "<kw-source-id>", "detail_level": "full" },
        "hitCount": 4,
        "offeredEvidenceIds": ["<ev-1>", "<ev-2>"],
        "newEvidenceCount": 2,
        "elapsedMs": 140,
        "errorCode": null,
        "stopReason": null
      }
    ],
    "intentTrace": {
      "primaryIntent": "VERSION_EVOLUTION",
      "secondaryIntents": ["RELATION_ANALYSIS"],
      "entities": ["Conv2d"],
      "originalQuery": "对比它最近三个版本的变化并分析调用影响",
      "rewrittenQuery": "对比 Conv2d 最近三个版本的变化并分析调用影响",
      "requiresContext": true,
      "requiresRetrieval": true,
      "complexity": "HIGH",
      "executionTier": "DEEP",
      "taskMode": "INVESTIGATION",
      "bypassRetrieval": false,
      "useConversationMemory": true,
      "suggestedTools": ["list_source_revisions", "diff_versions", "trace_call_graph"],
      "actualTools": ["list_source_revisions", "diff_versions", "trace_call_graph"],
      "fallbackTriggered": false,
      "fallbackReason": null,
      "elapsedMs": 185,
      "inputTokens": 310,
      "outputTokens": 92,
      "model": "qwen-plus",
      "budget": {
        "maxSteps": 12,
        "maxToolCalls": 12,
        "maxLlmCalls": 16,
        "maxTotalTokens": 96000
      }
    },
    "storageRef": null,
    "executionMode": "KNOWLEDGEWEAVER",
    "isMockResult": false,
    "agentContractVersion": "kw-external-v1",
    "createdAt": "2026-12-08T03:00:02Z"
  },
  "errorCode": null,
  "errorMessage": null,
  "retryable": false,
  "occurredAt": "2026-12-08T03:00:02Z"
}
```

- **Catalog-only answers** (e.g., `list_sources` or `list_source_revisions`): `statusDetail = "ANSWERED"`, `summary = <answer text>`, `references = []`.
- **Dual-version & historical citations**: `resourceVersionId` MUST remain strictly a KnowSphere `resource_versions.id` UUID (or `null` for `GIT_REPOSITORY` / historical KW revisions). Historical metadata is carried in optional `isHistorical`, `sourceRevisionId`, and `commitSha`.
- **Optional cited rankings**. Each tool trace may include up to ten `retrievalCandidates` for verified final references in the same generation and source scope. Fields are `referenceId`, final `rank`, `channels` (best rank per retriever), nullable `rerankScore` and `neighbor` (anchor rank for adjacent evidence). No additional quotes, raw candidates or source identifiers are sent. Old or compacted results can omit this field.
- **13-Tool Trace**: `toolTraces` covers all 13 native Function Calling tools (`bm25`, `dense`, `symbol`, `entity`, `graph`, `hybrid`, `list_sources`, `get_document_outline`, `read_context`, `grep_text`, `list_source_revisions`, `diff_versions`, `trace_call_graph`).
- **Optional Explicit Intent Trace (`intentTrace`)**: Backward-compatible optional field emitted when KnowledgeWeaver explicit intent recognition runs. Records `primaryIntent`, `secondaryIntents`, `entities`, `originalQuery`/`rewrittenQuery`, `complexity`, `executionTier` (`NON_KNOWLEDGE | LIGHT | STANDARD | DEEP`), `taskMode` (`QNA | INVESTIGATION`), `suggestedTools` vs `actualTools`, `fallbackTriggered`/`fallbackReason`, latency/token usage, and effective `budget`. Pure `CHITCHAT` responses (`bypassRetrieval: true`) return `statusDetail: "ANSWERED"`, `references: []`, `toolTraces: []`. Legacy messages/results omitting `intentTrace` remain fully supported.

### 4.2 Resource Sync Events (`kw.event.resource.synced`)

```json
{
  "messageId": "kw-evt:<command_message_id>:resource_synced",
  "taskId": null,
  "kind": "RESOURCE_SYNCED | RESOURCE_SYNC_FAILED",
  "traceId": "<trace-id>",
  "resourceId": "<ks-resource-uuid>",
  "spaceId": "<ks-space-uuid>",
  "kwSourceId": "<kw-source-uuid-or-null>",
  "commitSha": "<40-char-sha-or-null>",
  "revisionId": "<kw-revision-id-or-null>",
  "errorCode": null,
  "errorMessage": null,
  "retryable": false,
  "occurredAt": "2026-12-08T03:00:02Z"
}
```

## 5. Synchronous HTTP Proxy Contract (KnowSphere Backend → KnowledgeWeaver FastAPI)

KnowSphere Backend enforces workspace/KB RBAC on every request before calling KnowledgeWeaver's loopback FastAPI (`knowsphere.knowledgeweaver.base-url`), always scoping requests with `corpus_id = corpus_id_for_space(resource.spaceId)` and `source_id = resource.externalSourceId`:

| KnowSphere Backend Endpoint | KnowledgeWeaver FastAPI Endpoint |
|---|---|
| `POST /api/v1/resources/{resourceId}/refresh` | `POST /v1/sources/github` (if unmapped) or `POST /v1/sources/{kwSourceId}/refresh` (with `corpus_id`) |
| `GET /api/v1/resources/{resourceId}/revisions` | `GET /v1/sources/{kwSourceId}/revisions?corpus_id=...` |
| `POST /api/v1/resources/{resourceId}/diff` | `POST /v1/sources/{kwSourceId}/diff` (with `corpus_id`) |
| `GET /api/v1/resources/{resourceId}/outline` | `GET /v1/outline?corpus_id=...&source_id=...&source_ids=...` |
| `POST /api/v1/resources/{resourceId}/context/read` | `POST /v1/context/read` (with `corpus_id`, `source_id`, `source_ids`) |
| `POST /api/v1/resources/{resourceId}/grep` | `POST /v1/grep` (with `corpus_id`, `source_id`, `source_ids`) |
| `GET /api/v1/resources/{resourceId}/call-graph` | `GET /v1/call-graph?corpus_id=...&source_id=...&source_ids=...` |

KnowledgeWeaver also supports `GET /v1/evidence/{evidence_id}?generation_id=...&corpus_id=...&allow_historical=true` for hydrating historical revision citations during MQ bridge completion.

## 6. Idempotency & Error Handling

- KnowledgeWeaver's bridge deduplicates inbound commands by `messageId` (passing `idempotency_key = "mq:" + messageId` to `/v1/investigations`).
- KnowSphere's `AgentEventConsumer` deduplicates inbound task and resource sync events by `messageId` via `InboxService` + `TaskLifecycleService`.
- Permanent schema/input errors route to DLQ without infinite requeue; transient KnowSphere inbound consumer errors retry with bounded deliveries up to `consumerMaxDeliveries`, while upstream KnowledgeWeaver API 5xx/connection failures emit `FAILED` with `retryable=true`.
