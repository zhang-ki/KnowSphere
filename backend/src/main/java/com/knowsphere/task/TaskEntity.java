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
@Table(name = "tasks")
public class TaskEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "space_id", nullable = false, updatable = false)
    private UUID spaceId;

    @Column(name = "session_id", updatable = false)
    private UUID sessionId;

    @Column(name = "submitted_by", nullable = false, updatable = false)
    private UUID submittedBy;

    @Enumerated(EnumType.STRING)
    @Column(name = "operation", nullable = false, length = 32, updatable = false)
    private TaskOperation operation;

    @Column(name = "knowledge_base_ids_json", nullable = false, length = 2048, updatable = false)
    private String knowledgeBaseIdsJson;

    @Column(name = "input_question", nullable = false, length = 4000, updatable = false)
    private String inputQuestion;

    @Column(name = "input_focus_hints_json", nullable = false, length = 4096, updatable = false)
    private String inputFocusHintsJson;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private TaskStatus status;

    @Enumerated(EnumType.STRING)
    @Column(name = "execution_mode", nullable = false, length = 32)
    private ExecutionMode executionMode;

    @Column(name = "correlation_id", nullable = false, updatable = false)
    private UUID correlationId;

    @Column(name = "cancel_requested", nullable = false)
    private boolean cancelRequested;

    @Column(name = "cancel_requested_at")
    private Instant cancelRequestedAt;

    @Column(name = "error_code", length = 64)
    private String errorCode;

    @Column(name = "error_message", length = 2000)
    private String errorMessage;

    @Column(name = "error_retryable")
    private Boolean errorRetryable;

    @Column(name = "error_occurred_at")
    private Instant errorOccurredAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    protected TaskEntity() {
    }

    public TaskEntity(
            UUID id,
            UUID spaceId,
            UUID sessionId,
            UUID submittedBy,
            TaskOperation operation,
            String knowledgeBaseIdsJson,
            String inputQuestion,
            String inputFocusHintsJson,
            TaskStatus status,
            ExecutionMode executionMode,
            UUID correlationId,
            boolean cancelRequested,
            Instant cancelRequestedAt,
            String errorCode,
            String errorMessage,
            Boolean errorRetryable,
            Instant errorOccurredAt,
            Instant createdAt,
            Instant updatedAt,
            Instant finishedAt
    ) {
        this.id = id;
        this.spaceId = spaceId;
        this.sessionId = sessionId;
        this.submittedBy = submittedBy;
        this.operation = operation;
        this.knowledgeBaseIdsJson = knowledgeBaseIdsJson;
        this.inputQuestion = inputQuestion;
        this.inputFocusHintsJson = inputFocusHintsJson;
        this.status = status;
        this.executionMode = executionMode;
        this.correlationId = correlationId;
        this.cancelRequested = cancelRequested;
        this.cancelRequestedAt = cancelRequestedAt;
        this.errorCode = errorCode;
        this.errorMessage = errorMessage;
        this.errorRetryable = errorRetryable;
        this.errorOccurredAt = errorOccurredAt;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
        this.finishedAt = finishedAt;
    }

    public void markDispatched(Instant now) {
        this.status = TaskStatus.DISPATCHED;
        this.updatedAt = now;
    }

    public void markRunning(Instant now) {
        this.status = TaskStatus.RUNNING;
        this.updatedAt = now;
    }

    public void markSucceeded(Instant now) {
        this.status = TaskStatus.SUCCEEDED;
        this.updatedAt = now;
        this.finishedAt = now;
        this.errorCode = null;
        this.errorMessage = null;
        this.errorRetryable = null;
        this.errorOccurredAt = null;
    }

    public void markFailed(String code, String message, boolean retryable, Instant occurredAt) {
        this.status = TaskStatus.FAILED;
        this.errorCode = code;
        this.errorMessage = message != null && message.length() > 2000 ? message.substring(0, 2000) : message;
        this.errorRetryable = retryable;
        this.errorOccurredAt = occurredAt;
        this.updatedAt = occurredAt;
        this.finishedAt = occurredAt;
    }

    public void markCancelRequested(Instant now) {
        if (!this.cancelRequested) {
            this.cancelRequested = true;
            this.cancelRequestedAt = now;
            this.updatedAt = now;
        }
    }

    public UUID getId() {
        return id;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public UUID getSessionId() {
        return sessionId;
    }

    public UUID getSubmittedBy() {
        return submittedBy;
    }

    public TaskOperation getOperation() {
        return operation;
    }

    public String getKnowledgeBaseIdsJson() {
        return knowledgeBaseIdsJson;
    }

    public String getInputQuestion() {
        return inputQuestion;
    }

    public String getInputFocusHintsJson() {
        return inputFocusHintsJson;
    }

    public TaskStatus getStatus() {
        return status;
    }

    public ExecutionMode getExecutionMode() {
        return executionMode;
    }

    public UUID getCorrelationId() {
        return correlationId;
    }

    public boolean isCancelRequested() {
        return cancelRequested;
    }

    public Instant getCancelRequestedAt() {
        return cancelRequestedAt;
    }

    public String getErrorCode() {
        return errorCode;
    }

    public String getErrorMessage() {
        return errorMessage;
    }

    public Boolean getErrorRetryable() {
        return errorRetryable;
    }

    public Instant getErrorOccurredAt() {
        return errorOccurredAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getFinishedAt() {
        return finishedAt;
    }
}
