package com.knowsphere.task;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.inbox.InboxOutcome;
import com.knowsphere.inbox.InboxReceiptEntity;
import com.knowsphere.inbox.InboxService;
import com.knowsphere.knowledgebase.KnowledgeBaseRepository;
import com.knowsphere.messaging.PlatformMessageEnvelope;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.resource.ResourceEntity;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceVersionEntity;
import com.knowsphere.resource.ResourceVersionRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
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

    private static final TypeReference<List<String>> STRING_LIST_TYPE = new TypeReference<>() {};
    private static final TypeReference<List<ToolTraceItem>> TOOL_TRACE_LIST_TYPE = new TypeReference<>() {};
    private static final int MAX_TOOL_TRACES_JSON_LENGTH = 60_000;
    private static final String KW_AGENT_EVENT_PREFIX = "kw-evt:";

    private final TaskRepository taskRepository;
    private final TaskEventRepository taskEventRepository;
    private final TaskResultRepository taskResultRepository;
    private final ResultReferenceRepository resultReferenceRepository;
    private final KnowledgeBaseRepository knowledgeBaseRepository;
    private final ResourceRepository resourceRepository;
    private final ResourceVersionRepository resourceVersionRepository;
    private final OutboxService outboxService;
    private final InboxService inboxService;
    private final TaskSseBroadcaster sseBroadcaster;
    private final ObjectMapper objectMapper;

    public TaskLifecycleService(
            TaskRepository taskRepository,
            TaskEventRepository taskEventRepository,
            TaskResultRepository taskResultRepository,
            ResultReferenceRepository resultReferenceRepository,
            KnowledgeBaseRepository knowledgeBaseRepository,
            ResourceRepository resourceRepository,
            ResourceVersionRepository resourceVersionRepository,
            OutboxService outboxService,
            InboxService inboxService,
            TaskSseBroadcaster sseBroadcaster,
            ObjectMapper objectMapper
    ) {
        this.taskRepository = taskRepository;
        this.taskEventRepository = taskEventRepository;
        this.taskResultRepository = taskResultRepository;
        this.resultReferenceRepository = resultReferenceRepository;
        this.knowledgeBaseRepository = knowledgeBaseRepository;
        this.resourceRepository = resourceRepository;
        this.resourceVersionRepository = resourceVersionRepository;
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
        String payloadJson = writeJson(payload);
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

        broadcastAfterCommit(taskId, eventId, "task.status", payloadJson, false);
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
        String payloadJson = writeJson(payload);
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

        broadcastAfterCommit(taskId, eventId, "task.status", payloadJson, false);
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
        String payloadJson = writeJson(payload);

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

        broadcastAfterCommit(taskId, eventId, "task.progress", payloadJson, false);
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
        TaskResultProjection projection = persistResultProjection(task, resultDraft, effectiveTime);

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
        String payloadJson = writeJson(payload);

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

        broadcastAfterCommit(taskId, eventId, "task.completed", payloadJson, true);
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
        String payloadJson = writeJson(payload);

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

        broadcastAfterCommit(taskId, eventId, "task.failed", payloadJson, true);
        return new TaskTransitionOutcome(InboxOutcome.PROCESSED, task.getStatus(), eventId);
    }

    private TaskResultProjection persistResultProjection(
            TaskEntity task,
            TaskResultDraft draft,
            Instant defaultTime
    ) {
        UUID resultId = draft.id() != null ? draft.id() : UUID.randomUUID();
        Instant resultTime = draft.createdAt() != null ? draft.createdAt() : defaultTime;
        List<String> unanswered = draft.unansweredItems() == null ? List.of() : List.copyOf(draft.unansweredItems());
        String unansweredJson = writeJson(unanswered);
        List<ToolTraceItem> toolTraces = draft.toolTraces() == null ? null : List.copyOf(draft.toolTraces());
        String toolTracesJson = serializeToolTracesSafely(toolTraces);
        ExecutionMode effectiveExecutionMode = draft.executionMode() != null
                ? draft.executionMode()
                : task.getExecutionMode();
        String storageRef = draft.storageRef() != null
                ? draft.storageRef()
                : (draft.isMockResult() || effectiveExecutionMode == ExecutionMode.FAKE_AGENT_MOCK
                        ? "proj_mock_" + resultId
                        : null);

        TaskResultEntity resultEntity = new TaskResultEntity(
                resultId,
                task.getId(),
                task.getSpaceId(),
                draft.resultType(),
                draft.title(),
                draft.summary(),
                draft.statusDetail(),
                unansweredJson,
                storageRef,
                effectiveExecutionMode,
                draft.isMockResult(),
                draft.agentContractVersion() != null ? draft.agentContractVersion() : "NONE/TBD",
                resultTime,
                toolTracesJson
        );
        taskResultRepository.saveAndFlush(resultEntity);

        List<ResultReferenceItem> refItems = new ArrayList<>();
        List<ResultReferenceDraft> refDrafts = draft.references() == null ? List.of() : draft.references();
        int ordinal = 0;
        for (ResultReferenceDraft refDraft : refDrafts) {
            validateReferenceInSpace(task.getSpaceId(), refDraft);
            UUID refId = refDraft.id() != null ? refDraft.id() : UUID.randomUUID();
            ResultReferenceEntity refEntity = new ResultReferenceEntity(
                    refId,
                    resultId,
                    task.getId(),
                    task.getSpaceId(),
                    ordinal++,
                    refDraft.referenceType(),
                    refDraft.knowledgeBaseId(),
                    refDraft.resourceId(),
                    refDraft.resourceVersionId(),
                    refDraft.displayLabel(),
                    refDraft.excerptSummary(),
                    refDraft.locatorHint(),
                    refDraft.opaqueRef(),
                    true,
                    refDraft.isHistorical(),
                    truncateOptional(refDraft.sourceRevisionId(), 128),
                    truncateOptional(refDraft.commitSha(), 64),
                    resultTime
            );
            resultReferenceRepository.saveAndFlush(refEntity);
            refItems.add(ResultReferenceItem.from(refEntity));
        }

        return new TaskResultProjection(
                resultId,
                resultEntity.getResultType(),
                resultEntity.getTitle(),
                resultEntity.getSummary(),
                resultEntity.getStatusDetail(),
                unanswered,
                refItems,
                resultEntity.getStorageRef(),
                resultEntity.getCreatedAt(),
                toolTraces
        );
    }

    private void validateReferenceInSpace(UUID spaceId, ResultReferenceDraft refDraft) {
        if (refDraft.knowledgeBaseId() != null) {
            knowledgeBaseRepository.findByIdAndSpaceId(refDraft.knowledgeBaseId(), spaceId)
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Result reference knowledgeBaseId does not belong to task spaceId"));
        }
        if (refDraft.resourceId() != null) {
            ResourceEntity res = resourceRepository.findById(refDraft.resourceId())
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Result reference resourceId does not exist"));
            if (!res.getSpaceId().equals(spaceId)) {
                throw new IllegalArgumentException("Result reference resourceId does not belong to task spaceId");
            }
            if (refDraft.knowledgeBaseId() != null && !res.getKnowledgeBaseId().equals(refDraft.knowledgeBaseId())) {
                throw new IllegalArgumentException("Result reference resourceId does not belong to knowledgeBaseId");
            }
            if (refDraft.resourceVersionId() != null) {
                ResourceVersionEntity ver = resourceVersionRepository.findById(refDraft.resourceVersionId())
                        .orElseThrow(() -> new IllegalArgumentException("Result reference resourceVersionId does not exist"));
                if (!ver.getResourceId().equals(res.getId())) {
                    throw new IllegalArgumentException("Result reference resourceVersionId does not belong to resourceId");
                }
            }
        } else if (refDraft.resourceVersionId() != null) {
            throw new IllegalArgumentException("resourceVersionId cannot be set without resourceId");
        }
    }

    @Transactional(readOnly = true)
    public TaskResultProjection loadResultProjection(TaskResultEntity resultEntity, List<ResultReferenceEntity> refs) {
        if (resultEntity == null) {
            return null;
        }
        List<String> unanswered;
        try {
            unanswered = objectMapper.readValue(resultEntity.getUnansweredItemsJson(), STRING_LIST_TYPE);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to deserialize unanswered items", ex);
        }
        List<ResultReferenceItem> items = refs == null
                ? List.of()
                : refs.stream().map(ResultReferenceItem::from).toList();
        List<ToolTraceItem> toolTraces = deserializeToolTraces(resultEntity.getToolTracesJson());
        return new TaskResultProjection(
                resultEntity.getId(),
                resultEntity.getResultType(),
                resultEntity.getTitle(),
                resultEntity.getSummary(),
                resultEntity.getStatusDetail(),
                unanswered,
                items,
                resultEntity.getStorageRef(),
                resultEntity.getCreatedAt(),
                toolTraces
        );
    }

    private String serializeToolTracesSafely(List<ToolTraceItem> traces) {
        if (traces == null) {
            return null;
        }
        String serialized = writeJson(traces);
        if (serialized.length() <= MAX_TOOL_TRACES_JSON_LENGTH) {
            return serialized;
        }
        List<ToolTraceItem> compacted = traces.stream()
                .map(t -> new ToolTraceItem(
                        t.step(),
                        t.turn(),
                        t.toolName(),
                        null,
                        t.hitCount(),
                        t.offeredEvidenceIds() == null ? null
                                : t.offeredEvidenceIds().stream().limit(20).toList(),
                        t.newEvidenceCount(),
                        t.elapsedMs(),
                        t.errorCode(),
                        t.stopReason()
                ))
                .toList();
        String compactJson = writeJson(compacted);
        return compactJson.length() <= MAX_TOOL_TRACES_JSON_LENGTH ? compactJson : "[]";
    }

    private List<ToolTraceItem> deserializeToolTraces(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(json, TOOL_TRACE_LIST_TYPE);
        } catch (JsonProcessingException ex) {
            return List.of();
        }
    }

    private static String truncateOptional(String value, int maxLen) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxLen ? trimmed : trimmed.substring(0, maxLen);
    }

    private String findLatestEventId(UUID taskId) {
        return taskEventRepository.findFirstByTaskIdOrderByEventSeqDesc(taskId)
                .map(TaskEventEntity::getEventId)
                .orElse(null);
    }

    private void broadcastAfterCommit(UUID taskId, String eventId, String sseEventType, String payloadJson, boolean terminal) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    sseBroadcaster.publish(taskId, eventId, sseEventType, payloadJson, terminal);
                }
            });
        } else {
            sseBroadcaster.publish(taskId, eventId, sseEventType, payloadJson, terminal);
        }
    }

    private String writeJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize task event payload", ex);
        }
    }
}
