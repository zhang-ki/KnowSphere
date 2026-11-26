# KnowSphere ↔ KnowledgeWeaver Integration Contract (`kw-external-v1`)

- **Contract Version**: `kw-external-v1`
- **Status**: `CONFIRMED_BOTH`
- **Scope**: Asynchronous RabbitMQ integration between KnowSphere (Java / Spring Boot) and KnowledgeWeaver (Python / FastAPI + `LocalProduct`).

## 1. RabbitMQ Topology

- **Exchange**: `knowsphere.agent.exchange` (`topic`, durable)
- **Command Queue (KnowSphere → KnowledgeWeaver)**: `kw.commands` (bound to `kw.command.#`)
  - Routing key for task dispatch: `kw.command.task.dispatch`
- **Event Queue (KnowledgeWeaver → KnowSphere)**: `knowsphere.agent.events` (bound to `kw.event.#`)
  - Routing keys: `kw.event.task.running`, `kw.event.task.completed`, `kw.event.task.failed`
- **Dead-Letter Exchange / Queue**: `knowsphere.agent.dlx` → `knowsphere.agent.dlq`

## 2. Tenant / Space Isolation & Resource Mapping

- Every KnowSphere `spaceId` (UUID) maps 1:1 to KnowledgeWeaver `corpus_id` as the normalized lowercase UUID (`str(UUID(spaceId))`); non-UUID test identifiers map deterministically via `uuid5(NAMESPACE_URL, "knowsphere:space:" + spaceId)` so `corpus_id` always satisfies KnowledgeWeaver's `KW_CORPUS_ID` and `QueryContext.corpus_id` UUID contract.
- KnowledgeWeaver enforces `corpus_id` isolation across PostgreSQL and Qdrant queries; personal and team spaces never share a `corpus_id`. In single-corpus local mode, requests whose `corpus_id` does not match the instance's configured corpus are rejected (`MISSING_REFERENCE`) rather than silently falling back.
- KnowSphere `knowledgeBaseIds` and KnowledgeWeaver `source_ids` belong to separate domains and are not implicitly equivalent; source-level filtering is only applied when explicit KnowledgeWeaver `sourceIds`/`source_ids` are supplied.
- **Controlled File Access**: No permanent URLs, S3 credentials, or arbitrary host paths are sent over RabbitMQ. Resource sync/staging uses controlled local staging inside `KW_ALLOWED_ROOTS` or KnowSphere's scoped internal fetch endpoint.

## 3. Command Envelope (`PlatformMessageEnvelope`, KnowSphere → KnowledgeWeaver)

```json
{
  "schemaVersion": "ks-platform-msg-v1",
  "contractStatus": "CONFIRMED_BOTH",
  "messageId": "outbox:<uuid>",
  "outboxMessageId": "<uuid>",
  "taskId": "<uuid>",
  "spaceId": "<uuid>",
  "logicalType": "TASK_DISPATCHED",
  "traceId": "<trace-id>",
  "correlationId": "<uuid>",
  "payloadRef": "/api/v1/tasks/<uuid>",
  "opaquePayloadJson": "{\"operation\":\"QNA\",\"query\":\"...\",\"sourceIds\":[...]}",
  "createdAt": "2026-11-25T12:00:00Z"
}
```

## 4. Event Envelope (`InboundAgentMessage`, KnowledgeWeaver → KnowSphere)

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
        "knowledgeBaseId": null,
        "resourceId": null,
        "resourceVersionId": null,
        "displayLabel": "Source display name",
        "excerptSummary": "...",
        "locatorHint": "path#L10-L12",
        "opaqueRef": "kw:evidence:<generation_id>:<evidence_id>",
        "authorizationRequired": true
      }
    ],
    "storageRef": null,
    "executionMode": "KNOWLEDGEWEAVER",
    "isMockResult": false,
    "agentContractVersion": "kw-external-v1",
    "createdAt": "2026-11-25T12:00:02Z"
  },
  "errorCode": null,
  "errorMessage": null,
  "retryable": false,
  "occurredAt": "2026-11-25T12:00:02Z"
}
```

## 5. Idempotency & Error Handling

- KnowledgeWeaver's bridge deduplicates inbound commands by `messageId` (passing `idempotency_key = "mq:" + messageId` to `/v1/investigations`).
- KnowSphere's `AgentEventConsumer` deduplicates inbound events by `messageId` via `InboxService` + `TaskLifecycleService`.
- Permanent schema/input errors route to DLQ without infinite requeue; transient KnowSphere inbound consumer errors retry with bounded deliveries up to `consumerMaxDeliveries`, while upstream KnowledgeWeaver API 5xx/connection failures emit `FAILED` with `retryable=true`.
