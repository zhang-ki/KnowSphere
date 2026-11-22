package com.knowsphere.task;

import java.time.Instant;

public record TaskErrorSummary(
        String code,
        String message,
        boolean retryable,
        Instant occurredAt
) {
}
