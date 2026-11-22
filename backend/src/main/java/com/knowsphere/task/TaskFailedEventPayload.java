package com.knowsphere.task;

import java.time.Instant;
import java.util.UUID;

public record TaskFailedEventPayload(
        UUID taskId,
        TaskStatus status,
        ExecutionMode executionMode,
        TaskErrorSummary error,
        Instant occurredAt
) {
}
