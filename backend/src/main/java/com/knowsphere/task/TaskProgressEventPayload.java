package com.knowsphere.task;

import java.time.Instant;
import java.util.UUID;

public record TaskProgressEventPayload(
        UUID taskId,
        String stage,
        Integer percent,
        String message,
        ExecutionMode executionMode,
        Instant occurredAt
) {
}
