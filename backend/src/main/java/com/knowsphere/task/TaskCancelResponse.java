package com.knowsphere.task;

import java.time.Instant;
import java.util.UUID;

public record TaskCancelResponse(
        UUID taskId,
        TaskStatus status,
        boolean cancelRequested,
        Instant cancelRequestedAt,
        boolean remoteCancelSupported,
        String remoteCancelStatus,
        String message
) {
}
