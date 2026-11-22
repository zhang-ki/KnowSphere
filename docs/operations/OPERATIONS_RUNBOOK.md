# KnowSphere Operations & Troubleshooting Runbook

## 1. Service Health & Readiness Endpoints

Spring Boot Actuator exposes:
- `GET /actuator/health` — overall application status (`UP` when DB, disk, and messaging health indicators pass)
- `GET /actuator/health/liveness` — Kubernetes/Compose liveness probe
- `GET /actuator/health/readiness` — readiness probe (includes Flyway V1+V2+V3 schema validation)
- `GET /actuator/health/messaging` — non-sensitive messaging seam status (`local` details enabled; `prod` hides details behind `show-details: never`)

Example `/actuator/health/messaging` details:
```json
{
  "status": "UP",
  "details": {
    "messagingEnabled": false,
    "transportEnabled": false,
    "outboxBacklogByStatus": {
      "PENDING": 0,
      "PUBLISHED": 12,
      "FAILED": 0,
      "DEAD_LETTERED": 0
    },
    "inboundDeadLetters": 0
  }
}
```

## 2. Monitoring & Alert Thresholds

| Signal | Source | Warning Threshold | Critical / Action |
|---|---|---|---|
| API Health | `/actuator/health` | Non-200 or `status != UP` for > 30s | Check backend logs, DB connectivity, and disk space |
| Outbox `PENDING`/`FAILED` Backlog | `outboxBacklogByStatus.PENDING + FAILED` | `> 50` messages older than 2 min | Check RabbitMQ/transport connectivity and relay logs |
| Outbox Dead-Lettered (`DEAD_LETTERED`) | `outboxBacklogByStatus.DEAD_LETTERED` | `>= 1` | Inspect failure reason in `outbox_messages.last_error`, fix broker/route, replay via `OutboxDeadLetterReplayService` |
| Inbound Consumer DLQ | `inboundDeadLetters` | `>= 1` | Inspect `AgentEventConsumer.deadLetters()`, fix invalid/transient cause, replay with operator + reason |
| Agent Execution Mode | `Task.executionMode` / `TaskResult.isMockResult` | Unexpected `FAKE_AGENT_MOCK` in non-dev env | Verify `KNOWSPHERE_AGENT_MODE` and `SPRING_PROFILES_ACTIVE` (`prod` enforces `unbound` unless explicitly configured) |

## 3. Correlation & Log Redaction Policy

- Every HTTP request passes through `RequestCorrelationFilter`, assigning or preserving `X-Request-Id` and `X-Trace-Id`.
- Console logs in `local` profile print `[req=%X{requestId:-none} trc=%X{traceId:-none}]`.
- `requestId` and `traceId` propagate end-to-end into:
  - `ErrorResponse.error.requestId`
  - `audit_events.request_id` & `audit_events.trace_id`
  - `outbox_messages.trace_id` & `PlatformMessageEnvelope.traceId`
- **Strict Redaction Rules**:
  - Logs, `OutboxMessageEntity`, `PlatformMessageEnvelope`, and `ErrorResponse` MUST NEVER contain raw uploaded file contents, question bodies (`input.question`), passwords/tokens, embedded URL credentials, or private `object_key` / host filesystem paths.

## 4. Common Failure Scenarios & Remediation

### A. PostgreSQL Down or Flyway Validation Failure
- **Symptom**: Backend fails startup with `FlywayValidateException` or `Connection refused`, `/actuator/health` returns `503` / unreachable.
- **Checks**:
  1. `docker compose ps` and `docker compose logs postgres`
  2. Verify `KNOWSPHERE_DB_URL`, `KNOWSPHERE_DB_USERNAME`, `KNOWSPHERE_DB_PASSWORD`.
  3. Confirm migrations `V1__init_identity_org_space.sql`, `V2__init_kb_resource_storage.sql`, `V3__init_sessions_tasks_outbox.sql` have not been altered.
- **Recovery**: Restore PostgreSQL container/service or recover from backup (`docs/operations/BACKUP_AND_RESTORE.md`), then restart `backend`.

### B. RabbitMQ Down / Unroutable Outbox Messages (`DEAD_LETTERED`)
- **Symptom**: `outbox_messages` rows move `PENDING -> FAILED -> DEAD_LETTERED`; tasks stay in `QUEUED` (never falsely moved to `DISPATCHED`).
- **Why**: B07 `OutboxRelayService` retries with bounded exponential backoff up to `maxAttempts` (`5` by default) and moves persistent `NACK`/`TIMEOUT`/`UNROUTABLE` failures to `DEAD_LETTERED`.
- **Recovery**:
  1. Restore RabbitMQ connectivity (`docker compose logs rabbitmq`, verify exchange/routing config).
  2. Inspect `SELECT id, aggregate_id, attempt_count, last_error FROM outbox_messages WHERE status = 'DEAD_LETTERED';`.
  3. Replay audited via `OutboxDeadLetterReplayService.replay(outboxMessageId, "<operator>", "<incident-reason>")`, which resets status to `PENDING` and appends a `ReplayAuditEntry`.

### C. Object Storage Unavailable or Orphaned Object Cleanup
- **Symptom**: File uploads return `503 DEPENDENCY_UNAVAILABLE` (`UnavailableObjectStorageAdapter`) or fail I/O.
- **Checks**:
  1. Verify `KNOWSPHERE_STORAGE_PROVIDER=local` and `KNOWSPHERE_STORAGE_LOCAL_ROOT` points to a writable mounted volume (`knowsphere-storage`).
  2. Confirm Nginx `client_max_body_size` (`110m` in `deploy/nginx.conf`) matches `KNOWSPHERE_UPLOAD_MAX_REQUEST_SIZE=105MB`.
- **Orphan Reconciliation**:
  - If a DB transaction rolls back after `putObject`, `ResourceService` automatically deletes the object via `TransactionSynchronization.afterCompletion`.
  - If compensation fails, logs emit `ORPHAN_OBJECT_COMPENSATION_FAILED` with `objectKey`, `requestId`, and `traceId`. Operators can safely quarantine objects older than 15 minutes whose keys do not exist in `resource_versions.object_key`.

### D. SSE Stream Buffering / Reconnect Issues
- **Symptom**: Frontend receives SSE events only when the stream closes instead of real-time chunks.
- **Check**: Verify `deploy/nginx.conf` retains `proxy_buffering off;`, `proxy_cache off;`, `proxy_http_version 1.1;`, and `proxy_read_timeout 3600s;` on `location /api/`.
- **Reconnect Behavior**: Frontend `runTaskEventStream` fetches `GET /api/v1/tasks/{taskId}` for authoritative state and resumes `/api/v1/tasks/{taskId}/events` using `Last-Event-ID` (e.g. `evt_0003`) and `afterSeq`.

### E. KnowledgeWeaver Adapter Status (`KW_INTEGRATION_PENDING`)
- B08 (`KnowledgeWeaver Adapter`) is `BLOCKED_EXTERNAL` (`NONE/TBD`).
- Do NOT set `KNOWSPHERE_AGENT_MODE=knowledgeweaver` or enable unverified AMQP consumer routes until all 5 B08 external gates in `docs/integration/KNOWLEDGEWEAVER_CONTRACT_ALIGNMENT.md` are signed and verified.
