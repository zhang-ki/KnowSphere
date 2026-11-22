package com.knowsphere.task;

import java.time.Instant;
import java.util.UUID;

public record TaskSnapshotEventPayload(
        UUID taskId,
        TaskStatus status,
        ExecutionMode executionMode,
        String latestEventId,
        TaskResultProjection result,
        TaskErrorSummary error,
        Instant occurredAt
) {
}
