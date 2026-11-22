package com.knowsphere.task;

import java.util.List;
import java.util.UUID;

public record CreateTaskRequest(
        TaskOperation operation,
        UUID spaceId,
        List<UUID> knowledgeBaseIds,
        UUID sessionId,
        TaskInput input
) {
}
