package com.knowsphere.inbox;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "inbox_receipts")
public class InboxReceiptEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "consumer_name", nullable = false, length = 64)
    private String consumerName;

    @Column(name = "message_id", nullable = false, length = 128)
    private String messageId;

    @Column(name = "dedupe_key", nullable = false, length = 128)
    private String dedupeKey;

    @Column(name = "task_id")
    private UUID taskId;

    @Column(name = "event_type", nullable = false, length = 64)
    private String eventType;

    @Enumerated(EnumType.STRING)
    @Column(name = "outcome", nullable = false, length = 32)
    private InboxOutcome outcome;

    @Column(name = "detail_message", length = 500)
    private String detailMessage;

    @Column(name = "received_at", nullable = false, updatable = false)
    private Instant receivedAt;

    @Column(name = "processed_at", nullable = false)
    private Instant processedAt;

    protected InboxReceiptEntity() {
    }

    public InboxReceiptEntity(
            UUID id,
            String consumerName,
            String messageId,
            String dedupeKey,
            UUID taskId,
            String eventType,
            InboxOutcome outcome,
            String detailMessage,
            Instant receivedAt,
            Instant processedAt
    ) {
        this.id = id;
        this.consumerName = consumerName;
        this.messageId = messageId;
        this.dedupeKey = dedupeKey;
        this.taskId = taskId;
        this.eventType = eventType;
        this.outcome = outcome;
        this.detailMessage = detailMessage;
        this.receivedAt = receivedAt;
        this.processedAt = processedAt;
    }

    public UUID getId() {
        return id;
    }

    public String getConsumerName() {
        return consumerName;
    }

    public String getMessageId() {
        return messageId;
    }

    public String getDedupeKey() {
        return dedupeKey;
    }

    public UUID getTaskId() {
        return taskId;
    }

    public String getEventType() {
        return eventType;
    }

    public InboxOutcome getOutcome() {
        return outcome;
    }

    public String getDetailMessage() {
        return detailMessage;
    }

    public Instant getReceivedAt() {
        return receivedAt;
    }

    public Instant getProcessedAt() {
        return processedAt;
    }
}
