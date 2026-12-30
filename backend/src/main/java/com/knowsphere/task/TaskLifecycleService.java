package com.knowsphere.task;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.inbox.InboxOutcome;
import com.knowsphere.inbox.InboxReceiptEntity;
import com.knowsphere.inbox.InboxService;
import com.knowsphere.messaging.PlatformMessageEnvelope;
import com.knowsphere.outbox.OutboxService;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class TaskLifecycleService {

    public static final String CONSUMER_BROKER_DISPATCH = "platform.outbox.dispatcher";
    public static final String CONSUMER_AGENT_EVENTS = "platform.agent.events";

    private static final String KW_AGENT_EVENT_PREFIX = "kw-evt:";

    private final TaskRepository taskRepository;
    private final TaskEventRepository taskEventRepository;
    private final TaskResultStore resultStore;
    private final OutboxService outboxService;
    private final InboxService inboxService;
    private final TaskSseBroadcaster sseBroadcaster;
    private final ObjectMapper objectMapper;

    public TaskLifecycleService(
            TaskRepository taskRepository,
            TaskEventRepository taskEventRepository,
            TaskResultStore resultStore,
            OutboxService outboxService,
            InboxService inboxService,
            TaskSseBroadcaster sseBroadcaster,
            ObjectMapper objectMapper
    ) {
        this.taskRepository = taskRepository;
        this.taskEventRepository = taskEventRepository;
        this.resultStore = resultStore;
        this.outboxService = outboxService;
        this.inboxService = inboxService;
        this.sseBroadcaster = sseBroadcaster;
        this.objectMapper = objectMapper;
    }

    /**
     * Records broker publish confirmation -> transitions QUEUED to DISPATCHED only.
     * Never claims the remote agent has accepted or started running.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public TaskTransitionOutcome recordBrokerPublishConfirmation(
            UUID taskId,
            UUID outboxMessageId,
            String messageId,
            Instant occurredAt
    ) {
        Instant effectiveTime = occurredAt == null ? Instant.now() : occurredAt;
        TaskEntity task = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> new IllegalArgumentException("Task not found: " + taskId));
        Optional<InboxReceiptEntity> existing = inboxService.findExisting(CONSUMER_BROKER_DISPATCH, messageId);
        if (existing.isPresent()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_BROKER_DISPATCH,
                    messageId + ":dup:" + UUID.randomUUID(),
                    taskId,
                    "TASK_DISPATCHED",
                    InboxOutcome.DUPLICATE_IGNORED,
                    "Duplicate broker confirmation ignored for messageId=" + messageId,
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.DUPLICATE_IGNORED, task.getStatus(), findLatestEventId(taskId));
        }

        return applyDispatchConfirmation(task, outboxMessageId, messageId, effectiveTime);
    }

    private TaskTransitionOutcome applyDispatchConfirmation(
            TaskEntity task, UUID outboxMessageId, String messageId, Instant effectiveTime
    ) {
        UUID taskId = task.getId();
        if (outboxMessageId != null) {
            outboxService.markPublishedInTransaction(outboxMessageId, effectiveTime);
        }

        if (!task.getStatus().canTransitionTo(TaskStatus.DISPATCHED)) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_BROKER_DISPATCH,
                    messageId,
                    taskId,
                    "TASK_DISPATCHED",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Cannot transition from " + task.getStatus() + " to DISPATCHED",
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.REJECTED_STALE_STATE, task.getStatus(), findLatestEventId(taskId));
        }

        TaskStatus previousStatus = task.getStatus();
        task.markDispatched(effectiveTime);
        taskRepository.saveAndFlush(task);

        long nextSeq = taskEventRepository.findMaxEventSeq(taskId) + 1;
        String eventId = TaskEventEntity.formatEventId(nextSeq);
        TaskStatusEventPayload payload = new TaskStatusEventPayload(
                taskId,
                TaskStatus.DISPATCHED,
                previousStatus,
                task.getExecutionMode(),
                effectiveTime
        );
        String payloadJson = TaskJson.write(objectMapper, payload);
        TaskEventEntity eventEntity = new TaskEventEntity(
                UUID.randomUUID(),
                taskId,
                nextSeq,
                eventId,
                "task.status",
                "TASK_DISPATCHED",
                TaskStatus.DISPATCHED,
                previousStatus,
                null,
                null,
                null,
                payloadJson,
                CONSUMER_BROKER_DISPATCH,
                CONSUMER_BROKER_DISPATCH + ":" + messageId,
                effectiveTime
        );
        taskEventRepository.saveAndFlush(eventEntity);

        inboxService.recordReceiptInTransaction(
                CONSUMER_BROKER_DISPATCH,
                messageId,
                taskId,
                "TASK_DISPATCHED",
                InboxOutcome.PROCESSED,
                "Transitioned " + previousStatus + " -> DISPATCHED",
                effectiveTime
        );

        broadcastAfterCommit(taskId, nextSeq, "task.status", payloadJson, false);
        return new TaskTransitionOutcome(InboxOutcome.PROCESSED, task.getStatus(), eventId);
    }

    private void confirmDispatchFromKwStart(TaskEntity task, String messageId, Instant effectiveTime) {
        if (task.getStatus() != TaskStatus.QUEUED || task.getExecutionMode() != ExecutionMode.KNOWLEDGEWEAVER
                || !messageId.startsWith(KW_AGENT_EVENT_PREFIX + "outbox:") || !messageId.endsWith(":running")) {
            return;
        }
        // KW can deliver RUNNING before the publisher-confirm transaction has acquired the task row.
        // A reply for this task's persisted command is independent evidence of broker delivery.
        String commandId = messageId.substring(KW_AGENT_EVENT_PREFIX.length(), messageId.length() - ":running".length());
        outboxService.findByAggregate("TASK", task.getId()).stream()
                .filter(message -> "PLATFORM_TASK_SUBMITTED".equals(message.getLogicalType()))
                .filter(message -> commandId.equals(PlatformMessageEnvelope.messageIdFor(message.getId())))
                .findFirst()
                .ifPresent(message -> applyDispatchConfirmation(task, message.getId(), commandId, effectiveTime));
    }

    /**
     * Records an agent signal that execution has started (DISPATCHED -> RUNNING).
     */
    @Transactional
    public TaskTransitionOutcome recordAgentRunning(
            UUID taskId,
            String messageId,
            Instant occurredAt
    ) {
        Instant effectiveTime = occurredAt == null ? Instant.now() : occurredAt;
        TaskEntity task = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> new IllegalArgumentException("Task not found: " + taskId));
        Optional<InboxReceiptEntity> existing = inboxService.findExisting(CONSUMER_AGENT_EVENTS, messageId);
        if (existing.isPresent()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId + ":dup:" + UUID.randomUUID(),
                    taskId,
                    "TASK_RUNNING",
                    InboxOutcome.DUPLICATE_IGNORED,
                    "Duplicate agent RUNNING signal ignored for messageId=" + messageId,
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.DUPLICATE_IGNORED, task.getStatus(), findLatestEventId(taskId));
        }

        confirmDispatchFromKwStart(task, messageId, effectiveTime);
        if (!task.getStatus().canTransitionTo(TaskStatus.RUNNING)) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId,
                    taskId,
                    "TASK_RUNNING",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Cannot transition from " + task.getStatus() + " to RUNNING",
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.REJECTED_STALE_STATE, task.getStatus(), findLatestEventId(taskId));
        }

        TaskStatus previousStatus = task.getStatus();
        task.markRunning(effectiveTime);
        taskRepository.saveAndFlush(task);

        long nextSeq = taskEventRepository.findMaxEventSeq(taskId) + 1;
        String eventId = TaskEventEntity.formatEventId(nextSeq);
        TaskStatusEventPayload payload = new TaskStatusEventPayload(
                taskId,
                TaskStatus.RUNNING,
                previousStatus,
                task.getExecutionMode(),
                effectiveTime
        );
        String payloadJson = TaskJson.write(objectMapper, payload);
        TaskEventEntity eventEntity = new TaskEventEntity(
                UUID.randomUUID(),
                taskId,
                nextSeq,
                eventId,
                "task.status",
                "TASK_RUNNING",
                TaskStatus.RUNNING,
                previousStatus,
                null,
                null,
                null,
                payloadJson,
                CONSUMER_AGENT_EVENTS,
                CONSUMER_AGENT_EVENTS + ":" + messageId,
                effectiveTime
        );
        taskEventRepository.saveAndFlush(eventEntity);

        inboxService.recordReceiptInTransaction(
                CONSUMER_AGENT_EVENTS,
                messageId,
                taskId,
                "TASK_RUNNING",
                InboxOutcome.PROCESSED,
                "Transitioned " + previousStatus + " -> RUNNING",
                effectiveTime
        );

        broadcastAfterCommit(taskId, nextSeq, "task.status", payloadJson, false);
        return new TaskTransitionOutcome(InboxOutcome.PROCESSED, task.getStatus(), eventId);
    }

    /**
     * Records a progress update for a RUNNING task.
     * Stage and percent are only accepted in KNOWLEDGEWEAVER mode; mock mode keeps them null
     * and never fabricates percentage progress.
     */
    @Transactional
    public TaskTransitionOutcome recordTaskProgress(
            UUID taskId,
            String messageId,
            String stage,
            Integer percent,
            String progressMessage,
            Instant occurredAt
    ) {
        Instant effectiveTime = occurredAt == null ? Instant.now() : occurredAt;
        TaskEntity task = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> new IllegalArgumentException("Task not found: " + taskId));

        Optional<InboxReceiptEntity> existing = inboxService.findExisting(CONSUMER_AGENT_EVENTS, messageId);
        if (existing.isPresent()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId + ":dup:" + UUID.randomUUID(),
                    taskId,
                    "TASK_PROGRESS",
                    InboxOutcome.DUPLICATE_IGNORED,
                    "Duplicate progress event ignored for messageId=" + messageId,
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.DUPLICATE_IGNORED, task.getStatus(), findLatestEventId(taskId));
        }

        if (task.getStatus() != TaskStatus.RUNNING) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId,
                    taskId,
                    "TASK_PROGRESS",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Progress event rejected when task status is " + task.getStatus(),
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.REJECTED_STALE_STATE, task.getStatus(), findLatestEventId(taskId));
        }

        // Enforce null stage/percent when external contract is not confirmed
        String effectiveStage = task.getExecutionMode() == ExecutionMode.KNOWLEDGEWEAVER ? stage : null;
        Integer effectivePercent = task.getExecutionMode() == ExecutionMode.KNOWLEDGEWEAVER ? percent : null;
        String effectiveMsg = (progressMessage == null || progressMessage.isBlank())
                ? "处理中（未确认量化进度前 percent 保持 null）"
                : progressMessage.trim();

        long nextSeq = taskEventRepository.findMaxEventSeq(taskId) + 1;
        String eventId = TaskEventEntity.formatEventId(nextSeq);
        TaskProgressEventPayload payload = new TaskProgressEventPayload(
                taskId,
                effectiveStage,
                effectivePercent,
                effectiveMsg,
                task.getExecutionMode(),
                effectiveTime
        );
        String payloadJson = TaskJson.write(objectMapper, payload);

        TaskEventEntity eventEntity = new TaskEventEntity(
                UUID.randomUUID(),
                taskId,
                nextSeq,
                eventId,
                "task.progress",
                "TASK_PROGRESS",
                TaskStatus.RUNNING,
                TaskStatus.RUNNING,
                effectiveStage,
                effectivePercent,
                effectiveMsg,
                payloadJson,
                CONSUMER_AGENT_EVENTS,
                CONSUMER_AGENT_EVENTS + ":" + messageId,
                effectiveTime
        );
        taskEventRepository.saveAndFlush(eventEntity);

        inboxService.recordReceiptInTransaction(
                CONSUMER_AGENT_EVENTS,
                messageId,
                taskId,
                "TASK_PROGRESS",
                InboxOutcome.PROCESSED,
                "Recorded progress event " + eventId,
                effectiveTime
        );

        broadcastAfterCommit(taskId, nextSeq, "task.progress", payloadJson, false);
        return new TaskTransitionOutcome(InboxOutcome.PROCESSED, task.getStatus(), eventId);
    }

    /**
     * Completes a RUNNING task with a platform result projection and controlled references.
     * Terminal state SUCCEEDED is immutable once reached.
     */
    @Transactional
    public TaskTransitionOutcome recordTaskCompleted(
            UUID taskId,
            String messageId,
            TaskResultDraft resultDraft,
            Instant occurredAt
    ) {
        Instant effectiveTime = occurredAt == null ? Instant.now() : occurredAt;
        TaskEntity task = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> new IllegalArgumentException("Task not found: " + taskId));

        Optional<InboxReceiptEntity> existing = inboxService.findExisting(CONSUMER_AGENT_EVENTS, messageId);
        if (existing.isPresent()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId + ":dup:" + UUID.randomUUID(),
                    taskId,
                    "TASK_COMPLETED",
                    InboxOutcome.DUPLICATE_IGNORED,
                    "Duplicate completion event ignored for messageId=" + messageId,
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.DUPLICATE_IGNORED, task.getStatus(), findLatestEventId(taskId));
        }

        if (!task.getStatus().canTransitionTo(TaskStatus.SUCCEEDED)) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId,
                    taskId,
                    "TASK_COMPLETED",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Cannot transition from " + task.getStatus() + " to SUCCEEDED",
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.REJECTED_STALE_STATE, task.getStatus(), findLatestEventId(taskId));
        }

        TaskStatus previousStatus = task.getStatus();
        TaskResultProjection projection = resultStore.persistResultProjection(task, resultDraft, effectiveTime);

        task.markSucceeded(effectiveTime);
        taskRepository.saveAndFlush(task);

        long nextSeq = taskEventRepository.findMaxEventSeq(taskId) + 1;
        String eventId = TaskEventEntity.formatEventId(nextSeq);
        TaskCompletedEventPayload payload = new TaskCompletedEventPayload(
                taskId,
                TaskStatus.SUCCEEDED,
                task.getExecutionMode(),
                projection,
                effectiveTime
        );
        String payloadJson = TaskJson.write(objectMapper, payload);

        TaskEventEntity eventEntity = new TaskEventEntity(
                UUID.randomUUID(),
                taskId,
                nextSeq,
                eventId,
                "task.completed",
                "TASK_SUCCEEDED",
                TaskStatus.SUCCEEDED,
                previousStatus,
                null,
                null,
                null,
                payloadJson,
                CONSUMER_AGENT_EVENTS,
                CONSUMER_AGENT_EVENTS + ":" + messageId,
                effectiveTime
        );
        taskEventRepository.saveAndFlush(eventEntity);

        inboxService.recordReceiptInTransaction(
                CONSUMER_AGENT_EVENTS,
                messageId,
                taskId,
                "TASK_COMPLETED",
                InboxOutcome.PROCESSED,
                "Transitioned " + previousStatus + " -> SUCCEEDED",
                effectiveTime
        );

        broadcastAfterCommit(taskId, nextSeq, "task.completed", payloadJson, true);
        return new TaskTransitionOutcome(InboxOutcome.PROCESSED, task.getStatus(), eventId);
    }

    /**
     * Fails a non-terminal task (QUEUED / DISPATCHED / RUNNING -> FAILED).
     * Terminal state FAILED is immutable once reached.
     */
    @Transactional
    public TaskTransitionOutcome recordTaskFailed(
            UUID taskId,
            String messageId,
            String errorCode,
            String errorMessage,
            boolean retryable,
            Instant occurredAt
    ) {
        Instant effectiveTime = occurredAt == null ? Instant.now() : occurredAt;
        TaskEntity task = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> new IllegalArgumentException("Task not found: " + taskId));

        Optional<InboxReceiptEntity> existing = inboxService.findExisting(CONSUMER_AGENT_EVENTS, messageId);
        if (existing.isPresent()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId + ":dup:" + UUID.randomUUID(),
                    taskId,
                    "TASK_FAILED",
                    InboxOutcome.DUPLICATE_IGNORED,
                    "Duplicate failure event ignored for messageId=" + messageId,
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.DUPLICATE_IGNORED, task.getStatus(), findLatestEventId(taskId));
        }

        if (!task.getStatus().canTransitionTo(TaskStatus.FAILED)) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_AGENT_EVENTS,
                    messageId,
                    taskId,
                    "TASK_FAILED",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Cannot transition from " + task.getStatus() + " to FAILED",
                    effectiveTime
            );
            return new TaskTransitionOutcome(InboxOutcome.REJECTED_STALE_STATE, task.getStatus(), findLatestEventId(taskId));
        }

        TaskStatus previousStatus = task.getStatus();
        String safeCode = (errorCode == null || errorCode.isBlank()) ? "DEPENDENCY_UNAVAILABLE" : errorCode.trim();
        String safeMessage = (errorMessage == null || errorMessage.isBlank())
                ? "任务执行失败，请稍后重试"
                : errorMessage.trim();

        task.markFailed(safeCode, safeMessage, retryable, effectiveTime);
        taskRepository.saveAndFlush(task);

        TaskErrorSummary errorSummary = new TaskErrorSummary(safeCode, safeMessage, retryable, effectiveTime);
        long nextSeq = taskEventRepository.findMaxEventSeq(taskId) + 1;
        String eventId = TaskEventEntity.formatEventId(nextSeq);
        TaskFailedEventPayload payload = new TaskFailedEventPayload(
                taskId,
                TaskStatus.FAILED,
                task.getExecutionMode(),
                errorSummary,
                effectiveTime
        );
        String payloadJson = TaskJson.write(objectMapper, payload);

        TaskEventEntity eventEntity = new TaskEventEntity(
                UUID.randomUUID(),
                taskId,
                nextSeq,
                eventId,
                "task.failed",
                "TASK_FAILED",
                TaskStatus.FAILED,
                previousStatus,
                null,
                null,
                null,
                payloadJson,
                CONSUMER_AGENT_EVENTS,
                CONSUMER_AGENT_EVENTS + ":" + messageId,
                effectiveTime
        );
        taskEventRepository.saveAndFlush(eventEntity);

        inboxService.recordReceiptInTransaction(
                CONSUMER_AGENT_EVENTS,
                messageId,
                taskId,
                "TASK_FAILED",
                InboxOutcome.PROCESSED,
                "Transitioned " + previousStatus + " -> FAILED (" + safeCode + ")",
                effectiveTime
        );

        broadcastAfterCommit(taskId, nextSeq, "task.failed", payloadJson, true);
        return new TaskTransitionOutcome(InboxOutcome.PROCESSED, task.getStatus(), eventId);
    }

    private String findLatestEventId(UUID taskId) {
        return taskEventRepository.findFirstByTaskIdOrderByEventSeqDesc(taskId)
                .map(TaskEventEntity::getEventId)
                .orElse(null);
    }

    private void broadcastAfterCommit(UUID taskId, long sequence, String sseEventType, String payloadJson, boolean terminal) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    sseBroadcaster.publish(taskId, sequence, sseEventType, payloadJson, terminal);
                }
            });
        } else {
            sseBroadcaster.publish(taskId, sequence, sseEventType, payloadJson, terminal);
        }
    }
}
