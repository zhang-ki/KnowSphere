package com.knowsphere.task;

import java.util.UUID;

public record TaskLinks(
        String self,
        String events
) {
    public static TaskLinks forTask(UUID taskId) {
        return new TaskLinks(
                "/api/v1/tasks/" + taskId,
                "/api/v1/tasks/" + taskId + "/events"
        );
    }
}
