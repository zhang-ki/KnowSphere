package com.knowsphere.messaging;

import com.knowsphere.task.TaskResultDraft;
import java.time.Instant;
import java.util.UUID;

/** Platform-side inbound agent signal (NOT a KnowledgeWeaver wire format). */
public record InboundAgentMessage(
        String messageId,
        UUID taskId,
        Kind kind,
        String traceId,
        TaskResultDraft resultDraft,
        String errorCode,
        String errorMessage,
        boolean retryable,
        Instant occurredAt
) {
    public enum Kind { RUNNING, COMPLETED, FAILED }
}