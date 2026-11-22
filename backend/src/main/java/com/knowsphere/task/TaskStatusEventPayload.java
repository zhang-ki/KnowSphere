package com.knowsphere.task;

import java.time.Instant;
import java.util.UUID;

public record TaskStatusEventPayload(
        UUID taskId,
        TaskStatus status,
        TaskStatus previousStatus,
        ExecutionMode executionMode,
        Instant occurredAt
) {
}
