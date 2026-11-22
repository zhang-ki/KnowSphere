package com.knowsphere.outbox;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "outbox_messages")
public class OutboxMessageEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "aggregate_type", nullable = false, length = 64)
    private String aggregateType;

    @Column(name = "aggregate_id", nullable = false)
    private UUID aggregateId;

    @Column(name = "space_id", nullable = false)
    private UUID spaceId;

    @Column(name = "logical_type", nullable = false, length = 64)
    private String logicalType;

    @Column(name = "correlation_id", nullable = false)
    private UUID correlationId;

    @Column(name = "trace_id", nullable = false, length = 64)
    private String traceId;

    @Column(name = "payload_ref", length = 255)
    private String payloadRef;

    @Column(name = "opaque_payload_json", nullable = false, length = 16384)
    private String opaquePayloadJson;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private OutboxStatus status;

    @Column(name = "attempt_count", nullable = false)
    private int attemptCount;

    @Column(name = "max_attempts", nullable = false)
    private int maxAttempts;

    @Column(name = "next_attempt_at", nullable = false)
    private Instant nextAttemptAt;

    @Column(name = "last_error", length = 1000)
    private String lastError;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "published_at")
    private Instant publishedAt;

    protected OutboxMessageEntity() {
    }

    public OutboxMessageEntity(
            UUID id,
            String aggregateType,
            UUID aggregateId,
            UUID spaceId,
            String logicalType,
            UUID correlationId,
            String traceId,
            String payloadRef,
            String opaquePayloadJson,
            OutboxStatus status,
            int attemptCount,
            int maxAttempts,
            Instant nextAttemptAt,
            String lastError,
            Instant createdAt,
            Instant updatedAt,
            Instant publishedAt
    ) {
        this.id = id;
        this.aggregateType = aggregateType;
        this.aggregateId = aggregateId;
        this.spaceId = spaceId;
        this.logicalType = logicalType;
        this.correlationId = correlationId;
        this.traceId = traceId;
        this.payloadRef = payloadRef;
        this.opaquePayloadJson = opaquePayloadJson;
        this.status = status;
        this.attemptCount = attemptCount;
        this.maxAttempts = maxAttempts;
        this.nextAttemptAt = nextAttemptAt;
        this.lastError = lastError;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
        this.publishedAt = publishedAt;
    }

    public void markPublished(Instant now) {
        this.status = OutboxStatus.PUBLISHED;
        this.attemptCount += 1;
        this.publishedAt = now;
        this.updatedAt = now;
        this.lastError = null;
    }

    public void markAttemptFailed(String errorSummary, Instant nextRetryAt, Instant now) {
        this.attemptCount += 1;
        this.lastError = errorSummary != null && errorSummary.length() > 1000
                ? errorSummary.substring(0, 1000)
                : errorSummary;
        this.updatedAt = now;
        if (this.attemptCount >= this.maxAttempts) {
            this.status = OutboxStatus.DEAD_LETTERED;
        } else {
            this.status = OutboxStatus.FAILED;
            this.nextAttemptAt = nextRetryAt;
        }
    }

    public void requeueForReplay(Instant now) {
        this.status = OutboxStatus.PENDING;
        this.attemptCount = 0;
        this.nextAttemptAt = now;
        this.updatedAt = now;
        this.lastError = null;
    }

    public UUID getId() {
        return id;
    }

    public String getAggregateType() {
        return aggregateType;
    }

    public UUID getAggregateId() {
        return aggregateId;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public String getLogicalType() {
        return logicalType;
    }

    public UUID getCorrelationId() {
        return correlationId;
    }

    public String getTraceId() {
        return traceId;
    }

    public String getPayloadRef() {
        return payloadRef;
    }

    public String getOpaquePayloadJson() {
        return opaquePayloadJson;
    }

    public OutboxStatus getStatus() {
        return status;
    }

    public int getAttemptCount() {
        return attemptCount;
    }

    public int getMaxAttempts() {
        return maxAttempts;
    }

    public Instant getNextAttemptAt() {
        return nextAttemptAt;
    }

    public String getLastError() {
        return lastError;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getPublishedAt() {
        return publishedAt;
    }
}
