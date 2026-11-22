package com.knowsphere.task;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "task_events")
public class TaskEventEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "task_id", nullable = false, updatable = false)
    private UUID taskId;

    @Column(name = "event_seq", nullable = false, updatable = false)
    private long eventSeq;

    @Column(name = "event_id", nullable = false, length = 64, updatable = false)
    private String eventId;

    @Column(name = "sse_event_type", nullable = false, length = 32, updatable = false)
    private String sseEventType;

    @Column(name = "domain_event_type", nullable = false, length = 64, updatable = false)
    private String domainEventType;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", length = 32, updatable = false)
    private TaskStatus status;

    @Enumerated(EnumType.STRING)
    @Column(name = "previous_status", length = 32, updatable = false)
    private TaskStatus previousStatus;

    @Column(name = "progress_stage", length = 120, updatable = false)
    private String progressStage;

    @Column(name = "progress_percent", updatable = false)
    private Integer progressPercent;

    @Column(name = "progress_message", length = 1000, updatable = false)
    private String progressMessage;

    @Column(name = "payload_json", nullable = false, length = 32768, updatable = false)
    private String payloadJson;

    @Column(name = "source", nullable = false, length = 64, updatable = false)
    private String source;

    @Column(name = "dedupe_key", nullable = false, length = 128, updatable = false)
    private String dedupeKey;

    @Column(name = "occurred_at", nullable = false, updatable = false)
    private Instant occurredAt;

    protected TaskEventEntity() {
    }

    public TaskEventEntity(
            UUID id,
            UUID taskId,
            long eventSeq,
            String eventId,
            String sseEventType,
            String domainEventType,
            TaskStatus status,
            TaskStatus previousStatus,
            String progressStage,
            Integer progressPercent,
            String progressMessage,
            String payloadJson,
            String source,
            String dedupeKey,
            Instant occurredAt
    ) {
        this.id = id;
        this.taskId = taskId;
        this.eventSeq = eventSeq;
        this.eventId = eventId;
        this.sseEventType = sseEventType;
        this.domainEventType = domainEventType;
        this.status = status;
        this.previousStatus = previousStatus;
        this.progressStage = progressStage;
        this.progressPercent = progressPercent;
        this.progressMessage = progressMessage;
        this.payloadJson = payloadJson;
        this.source = source;
        this.dedupeKey = dedupeKey;
        this.occurredAt = occurredAt;
    }

    public static String formatEventId(long eventSeq) {
        return String.format("evt_%04d", eventSeq);
    }

    public UUID getId() {
        return id;
    }

    public UUID getTaskId() {
        return taskId;
    }

    public long getEventSeq() {
        return eventSeq;
    }

    public String getEventId() {
        return eventId;
    }

    public String getSseEventType() {
        return sseEventType;
    }

    public String getDomainEventType() {
        return domainEventType;
    }

    public TaskStatus getStatus() {
        return status;
    }

    public TaskStatus getPreviousStatus() {
        return previousStatus;
    }

    public String getProgressStage() {
        return progressStage;
    }

    public Integer getProgressPercent() {
        return progressPercent;
    }

    public String getProgressMessage() {
        return progressMessage;
    }

    public String getPayloadJson() {
        return payloadJson;
    }

    public String getSource() {
        return source;
    }

    public String getDedupeKey() {
        return dedupeKey;
    }

    public Instant getOccurredAt() {
        return occurredAt;
    }
}
