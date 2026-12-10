package com.knowsphere.messaging;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.knowsphere.task.TaskResultDraft;
import java.time.Instant;
import java.util.UUID;

/** Platform-side inbound agent signal implementing kw-external-v1 task and resource sync events. */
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
        Integer summaryCoveredTurns,
        UUID resourceId,
        UUID spaceId,
        String kwSourceId,
        String commitSha,
        String revisionId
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
        this(
                messageId,
                taskId,
                kind,
                traceId,
                resultDraft,
                errorCode,
                errorMessage,
                retryable,
                occurredAt,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null
        );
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
        this(
                messageId,
                taskId,
                kind,
                traceId,
                resultDraft,
                errorCode,
                errorMessage,
                retryable,
                occurredAt,
                conversationSummary,
                summaryCoveredUntil,
                null,
                null,
                null,
                null,
                null,
                null
        );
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
            Instant summaryCoveredUntil,
            Integer summaryCoveredTurns
    ) {
        this(
                messageId,
                taskId,
                kind,
                traceId,
                resultDraft,
                errorCode,
                errorMessage,
                retryable,
                occurredAt,
                conversationSummary,
                summaryCoveredUntil,
                summaryCoveredTurns,
                null,
                null,
                null,
                null,
                null
        );
    }

    public static InboundAgentMessage resourceSyncEvent(
            String messageId,
            Kind kind,
            String traceId,
            UUID resourceId,
            UUID spaceId,
            String kwSourceId,
            String commitSha,
            String revisionId,
            String errorCode,
            String errorMessage,
            boolean retryable,
            Instant occurredAt
    ) {
        return new InboundAgentMessage(
                messageId,
                null,
                kind,
                traceId,
                null,
                errorCode,
                errorMessage,
                retryable,
                occurredAt,
                null,
                null,
                null,
                resourceId,
                spaceId,
                kwSourceId,
                commitSha,
                revisionId
        );
    }

    public enum Kind {
        RUNNING,
        COMPLETED,
        FAILED,
        RESOURCE_SYNCING,
        RESOURCE_SYNCED,
        RESOURCE_SYNC_FAILED
    }
}
