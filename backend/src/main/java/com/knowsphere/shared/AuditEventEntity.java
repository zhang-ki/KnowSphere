package com.knowsphere.shared;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "audit_events")
public class AuditEventEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "actor_user_id")
    private UUID actorUserId;

    @Column(name = "action", nullable = false, length = 64)
    private String action;

    @Column(name = "object_type", nullable = false, length = 64)
    private String objectType;

    @Column(name = "object_id")
    private UUID objectId;

    @Column(name = "space_id")
    private UUID spaceId;

    @Column(name = "request_id", nullable = false, length = 64)
    private String requestId;

    @Column(name = "trace_id", nullable = false, length = 64)
    private String traceId;

    @Column(name = "occurred_at", nullable = false)
    private Instant occurredAt;

    @Column(name = "metadata_json", nullable = false, length = 16384)
    private String metadataJson;

    protected AuditEventEntity() {
    }

    public AuditEventEntity(
            UUID id,
            UUID actorUserId,
            String action,
            String objectType,
            UUID objectId,
            UUID spaceId,
            String requestId,
            String traceId,
            Instant occurredAt,
            String metadataJson
    ) {
        this.id = id;
        this.actorUserId = actorUserId;
        this.action = action;
        this.objectType = objectType;
        this.objectId = objectId;
        this.spaceId = spaceId;
        this.requestId = requestId;
        this.traceId = traceId;
        this.occurredAt = occurredAt;
        this.metadataJson = metadataJson;
    }

    public UUID getId() {
        return id;
    }

    public UUID getActorUserId() {
        return actorUserId;
    }

    public String getAction() {
        return action;
    }

    public String getObjectType() {
        return objectType;
    }

    public UUID getObjectId() {
        return objectId;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public String getRequestId() {
        return requestId;
    }

    public String getTraceId() {
        return traceId;
    }

    public Instant getOccurredAt() {
        return occurredAt;
    }

    public String getMetadataJson() {
        return metadataJson;
    }
}
