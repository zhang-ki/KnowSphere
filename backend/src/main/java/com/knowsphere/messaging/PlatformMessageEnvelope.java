package com.knowsphere.messaging;

import com.knowsphere.outbox.OutboxMessageEntity;
import java.time.Instant;
import java.util.UUID;

/**
 * KnowSphere platform-side, versioned envelope. This is NOT a KnowledgeWeaver wire protocol:
 * contractStatus stays NONE/TBD until a joint contract is agreed and hash-pinned.
 */
public record PlatformMessageEnvelope(
        String schemaVersion,
        String contractStatus,
        String messageId,
        UUID outboxMessageId,
        UUID taskId,
        UUID spaceId,
        String logicalType,
        String traceId,
        UUID correlationId,
        String payloadRef,
        String opaquePayloadJson,
        Instant createdAt
) {
    public static final String SCHEMA_VERSION = "ks-platform-msg-v1";
    public static final String CONTRACT_STATUS = "NONE/TBD";

    public static PlatformMessageEnvelope from(OutboxMessageEntity m) {
        return new PlatformMessageEnvelope(
                SCHEMA_VERSION, CONTRACT_STATUS, messageIdFor(m.getId()), m.getId(), m.getAggregateId(),
                m.getSpaceId(), m.getLogicalType(), m.getTraceId(), m.getCorrelationId(),
                m.getPayloadRef(), m.getOpaquePayloadJson(), m.getCreatedAt());
    }

    public static String messageIdFor(UUID outboxMessageId) {
        return "outbox:" + outboxMessageId;
    }
}