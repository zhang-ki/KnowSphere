package com.knowsphere.task;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record TaskResponse(
        UUID id,
        UUID spaceId,
        UUID sessionId,
        UUID submittedBy,
        TaskOperation operation,
        List<UUID> knowledgeBaseIds,
        TaskInput input,
        TaskStatus status,
        ExecutionMode executionMode,
        UUID correlationId,
        TaskLinks links,
        TaskResultProjection result,
        TaskErrorSummary error,
        Instant createdAt,
        Instant updatedAt,
        Instant finishedAt
) {
}
