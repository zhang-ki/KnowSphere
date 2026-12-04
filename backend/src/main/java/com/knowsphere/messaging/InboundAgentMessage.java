package com.knowsphere.messaging;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.knowsphere.task.TaskResultDraft;
import java.time.Instant;
import java.util.UUID;

/** Platform-side inbound agent signal (NOT a KnowledgeWeaver wire format). */
@JsonIgnoreProperties(ignoreUnknown = true)
public record InboundAgentMessage(
        String messageId,
        UUID taskId,
        Kind kind,
        String traceId,
        TaskResultDraft resultDraft,
        String errorCode,
        String errorMessage,
        boolean retryable,
        Instant occurredAt,
        String conversationSummary,
        Instant summaryCoveredUntil,
        Integer summaryCoveredTurns
) {
    public InboundAgentMessage(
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
        this(messageId, taskId, kind, traceId, resultDraft, errorCode, errorMessage, retryable, occurredAt, null, null, null);
    }

    public InboundAgentMessage(
            String messageId,
            UUID taskId,
            Kind kind,
            String traceId,
            TaskResultDraft resultDraft,
            String errorCode,
            String errorMessage,
            boolean retryable,
            Instant occurredAt,
            String conversationSummary,
            Instant summaryCoveredUntil
    ) {
        this(messageId, taskId, kind, traceId, resultDraft, errorCode, errorMessage, retryable, occurredAt, conversationSummary, summaryCoveredUntil, null);
    }

    public enum Kind { RUNNING, COMPLETED, FAILED }
}