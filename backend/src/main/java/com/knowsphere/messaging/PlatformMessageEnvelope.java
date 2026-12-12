package com.knowsphere.messaging;

import com.knowsphere.outbox.OutboxMessageEntity;
import java.time.Instant;
import java.util.UUID;

/**
 * KnowSphere platform-side, versioned envelope.
 * Platform-only/mock outbox records default to {@code NONE/TBD}; {@link RabbitMqOutboxTransport} stamps
 * {@code CONFIRMED_BOTH} on the wire when publishing under {@code contracts/knowledgeweaver/kw-external-v1.md}.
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
    public static final String CONTRACT_STATUS_CONFIRMED_BOTH = "CONFIRMED_BOTH";

    public static PlatformMessageEnvelope from(OutboxMessageEntity m) {
        return new PlatformMessageEnvelope(
                SCHEMA_VERSION, CONTRACT_STATUS, messageIdFor(m.getId()), m.getId(), m.getAggregateId(),
                m.getSpaceId(), m.getLogicalType(), m.getTraceId(), m.getCorrelationId(),
                m.getPayloadRef(), m.getOpaquePayloadJson(), m.getCreatedAt());
    }

    PlatformMessageEnvelope forKnowledgeWeaver(String payloadJson) {
        return new PlatformMessageEnvelope(
                schemaVersion, CONTRACT_STATUS_CONFIRMED_BOTH, messageId, outboxMessageId,
                taskId, spaceId, logicalType, traceId, correlationId, payloadRef, payloadJson, createdAt);
    }

    public static String messageIdFor(UUID outboxMessageId) {
        return "outbox:" + outboxMessageId;
    }
}