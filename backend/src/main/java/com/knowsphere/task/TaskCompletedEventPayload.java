package com.knowsphere.task;

import java.time.Instant;
import java.util.UUID;

public record TaskCompletedEventPayload(
        UUID taskId,
        TaskStatus status,
        ExecutionMode executionMode,
        TaskResultProjection result,
        Instant occurredAt
) {
}
