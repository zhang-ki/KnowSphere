package com.knowsphere.task;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.agent.AgentPort;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.knowledgebase.KnowledgeBaseEntity;
import com.knowsphere.knowledgebase.KnowledgeBaseService;
import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.resource.ResourceObjectContent;
import com.knowsphere.resource.ResourceService;
import com.knowsphere.session.SessionEntity;
import com.knowsphere.session.SessionRepository;
import com.knowsphere.session.SessionService;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.shared.IdempotencyService;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.shared.PaginationParams;
import com.knowsphere.space.SpaceAuthorizationService;
import com.knowsphere.space.SpaceStatus;
import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Service
public class TaskService {

    public static final String AGGREGATE_TYPE_TASK = "TASK";
    public static final String LOGICAL_TYPE_TASK_SUBMITTED = "PLATFORM_TASK_SUBMITTED";
    private static final long SSE_TIMEOUT_MS = 300_000L;
    private static final Pattern EVENT_ID_PATTERN = Pattern.compile("^evt_(\\d+)$");

    private final TaskRepository taskRepository;
    private final TaskKnowledgeBaseRepository taskKnowledgeBaseRepository;
    private final TaskEventRepository taskEventRepository;
    private final TaskResultRepository taskResultRepository;
    private final ResultReferenceRepository resultReferenceRepository;
    private final TaskQueryRepository taskQueryRepository;
    private final TaskResultStore resultStore;
    private final TaskSseBroadcaster sseBroadcaster;
    private final SessionRepository sessionRepository;
    private final SessionService sessionService;
    private final KnowledgeBaseService knowledgeBaseService;
    private final ResourceService resourceService;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final OutboxService outboxService;
    private final AgentPort agentPort;
    private final IdempotencyService idempotencyService;
    private final AuditService auditService;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate freshReadOnlyTx;

    public TaskService(
            TaskRepository taskRepository,
            TaskKnowledgeBaseRepository taskKnowledgeBaseRepository,
            TaskEventRepository taskEventRepository,
            TaskResultRepository taskResultRepository,
            ResultReferenceRepository resultReferenceRepository,
            TaskQueryRepository taskQueryRepository,
            TaskResultStore resultStore,
            TaskSseBroadcaster sseBroadcaster,
            SessionRepository sessionRepository,
            SessionService sessionService,
            KnowledgeBaseService knowledgeBaseService,
            ResourceService resourceService,
            SpaceAuthorizationService spaceAuthorizationService,
            OutboxService outboxService,
            AgentPort agentPort,
            IdempotencyService idempotencyService,
            AuditService auditService,
            ObjectMapper objectMapper,
            PlatformTransactionManager transactionManager
    ) {
        this.taskRepository = taskRepository;
        this.taskKnowledgeBaseRepository = taskKnowledgeBaseRepository;
        this.taskEventRepository = taskEventRepository;
        this.taskResultRepository = taskResultRepository;
        this.resultReferenceRepository = resultReferenceRepository;
        this.taskQueryRepository = taskQueryRepository;
        this.resultStore = resultStore;
        this.sseBroadcaster = sseBroadcaster;
        this.sessionRepository = sessionRepository;
        this.sessionService = sessionService;
        this.knowledgeBaseService = knowledgeBaseService;
        this.resourceService = resourceService;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.outboxService = outboxService;
        this.agentPort = agentPort;
        this.idempotencyService = idempotencyService;
        this.auditService = auditService;
        this.objectMapper = objectMapper;
        this.freshReadOnlyTx = new TransactionTemplate(transactionManager);
        this.freshReadOnlyTx.setReadOnly(true);
        this.freshReadOnlyTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Transactional(readOnly = true)
    public PageResponse<TaskResponse> listTasks(
            ActorPrincipal actor,
            UUID spaceId,
            UUID sessionId,
            UUID knowledgeBaseId,
            TaskOperation operation,
            TaskStatus status,
            Integer rawPage,
            Integer rawPageSize
    ) {
        if (spaceId != null) {
            spaceAuthorizationService.requireMember(spaceId, actor.userId());
        }
        if (sessionId != null) {
            SessionEntity session = sessionService.requireReadableSession(sessionId, actor.userId());
            if (spaceId != null && !session.getSpaceId().equals(spaceId)) {
                throw ApiException.notFound("请求的会话不存在或当前不可见");
            }
        }
        if (knowledgeBaseId != null) {
            KnowledgeBaseService.KnowledgeBaseAccessContext kbCtx =
                    knowledgeBaseService.requireReadableKnowledgeBase(knowledgeBaseId, actor.userId());
            if (spaceId != null && !kbCtx.knowledgeBase().getSpaceId().equals(spaceId)) {
                throw ApiException.notFound("请求的知识库不存在或当前不可见");
            }
        }
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        return taskQueryRepository.findAccessibleTasks(
                actor.userId(),
                spaceId,
                sessionId,
                knowledgeBaseId,
                operation,
                status,
                pageable
        );
    }

    @Transactional(readOnly = true)
    public PageResponse<TaskResponse> listSessionTasks(
            ActorPrincipal actor,
            UUID sessionId,
            TaskStatus status,
            Integer rawPage,
            Integer rawPageSize
    ) {
        SessionEntity session = sessionService.requireReadableSession(sessionId, actor.userId());
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        return taskQueryRepository.findAccessibleTasks(
                actor.userId(),
                session.getSpaceId(),
                session.getId(),
                null,
                null,
                status,
                pageable
        );
    }

    public ResponseEntity<TaskResponse> createTask(
            ActorPrincipal actor,
            CreateTaskRequest rawRequest,
            String idempotencyKey
    ) {
        if (rawRequest.spaceId() == null) {
            throw ApiException.invalidArgument(
                    "spaceId 不能为空",
                    List.of(new ErrorDetail("spaceId", "REQUIRED", "SPACE_ID_REQUIRED", "请提供目标空间 ID"))
            );
        }
        return createTaskInSpace(
                actor,
                rawRequest.spaceId(),
                rawRequest,
                "/api/v1/tasks",
                idempotencyKey
        );
    }

    public ResponseEntity<TaskResponse> createTaskForSpace(
            ActorPrincipal actor,
            UUID spaceId,
            CreateTaskRequest rawRequest,
            String idempotencyKey
    ) {
        if (rawRequest.spaceId() != null && !rawRequest.spaceId().equals(spaceId)) {
            throw ApiException.invalidArgument(
                    "路径中的 spaceId 与请求体中的 spaceId 不一致",
                    List.of(new ErrorDetail("spaceId", "MISMATCH", "SPACE_ID_MISMATCH", "请求体 spaceId 与路径不一致"))
            );
        }
        return createTaskInSpace(
                actor,
                spaceId,
                rawRequest,
                "/api/v1/spaces/" + spaceId + "/tasks",
                idempotencyKey
        );
    }

    private ResponseEntity<TaskResponse> createTaskInSpace(
            ActorPrincipal actor,
            UUID spaceId,
            CreateTaskRequest rawRequest,
            String requestPath,
            String idempotencyKey
    ) {
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(spaceId, actor.userId());
        requireActiveSpace(spaceContext);

        ValidatedTaskSubmission validated = validateAndNormalizeRequest(spaceId, rawRequest);
        CreateTaskRequest normalizedForHash = new CreateTaskRequest(
                validated.operation(),
                spaceId,
                validated.knowledgeBaseIds(),
                validated.sessionId(),
                new TaskInput(
                        validated.question(),
                        validated.focusHints().isEmpty() ? null : validated.focusHints()
                )
        );

        return idempotencyService.execute(
                actor.userId(),
                "POST",
                requestPath,
                idempotencyKey,
                normalizedForHash,
                HttpStatus.ACCEPTED,
                TaskResponse.class,
                () -> createTaskAndOutboxAtomically(actor, spaceId, validated)
        );
    }

    @Transactional(readOnly = true)
    public TaskResponse getTask(ActorPrincipal actor, UUID taskId) {
        TaskEntity task = requireReadableTask(taskId, actor.userId());
        return taskQueryRepository.toTaskResponse(task);
    }

    @Transactional(readOnly = true)
    public TaskResultResponse getTaskResult(ActorPrincipal actor, UUID taskId) {
        TaskEntity task = requireReadableTask(taskId, actor.userId());
        TaskResultEntity resultEntity = taskResultRepository.findByTaskId(taskId)
                .orElseThrow(() -> ApiException.notFound("当前任务尚未生成可查看的结果投影"));

        List<ResultReferenceEntity> refs = resultReferenceRepository.findByTaskIdOrderByOrdinalAsc(taskId);
        // Re-verify that every referenced KB/resource still belongs to the authorized space
        for (ResultReferenceEntity ref : refs) {
            if (!ref.getSpaceId().equals(task.getSpaceId())) {
                throw ApiException.notFound("结果引用不存在或当前不可见");
            }
        }
        TaskResultProjection projection = resultStore.loadResultProjection(resultEntity, refs, resultStore.referenceResources(refs));
        return TaskResultResponse.from(projection, taskId, resultEntity);
    }

    @Transactional(readOnly = true)
    public ResultReferenceItem getResultReference(ActorPrincipal actor, UUID taskId, UUID referenceId) {
        TaskEntity task = requireReadableTask(taskId, actor.userId());
        ResultReferenceEntity ref = resultReferenceRepository.findById(referenceId)
                .filter(r -> r.getTaskId().equals(taskId) && r.getSpaceId().equals(task.getSpaceId()))
                .orElseThrow(() -> ApiException.notFound("请求的结果引用不存在或当前不可见"));
        return resultStore.referenceItem(ref, resultStore.referenceResources(List.of(ref)));
    }

    @Transactional(readOnly = true)
    public ResourceObjectContent loadReferencedResourceContent(
            ActorPrincipal actor,
            UUID taskId,
            UUID referenceId
    ) {
        ResultReferenceItem ref = getResultReference(actor, taskId, referenceId);
        if (ref.resourceId() == null) {
            throw ApiException.invalidState(
                    "该结果引用未关联平台可读取的资源对象",
                    List.of(new ErrorDetail("referenceId", "NO_RESOURCE_LINKED", "REFERENCE_CONTENT_UNAVAILABLE", "仅关联文件资源的引用可读取内容"))
            );
        }
        if (ref.resourceVersionId() != null) {
            return resourceService.loadResourceVersionContent(actor, ref.resourceId(), ref.resourceVersionId());
        }
        return resourceService.loadLatestResourceContent(actor, ref.resourceId());
    }

    /**
     * Records a platform-local cancellation request flag without falsely claiming
     * remote KnowledgeWeaver cancellation is supported or completed.
     */
    @Transactional
    public TaskCancelResponse requestTaskCancel(ActorPrincipal actor, UUID taskId) {
        TaskEntity lookup = taskRepository.findById(taskId)
                .orElseThrow(() -> ApiException.notFound("请求的任务不存在或当前不可见"));
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(lookup.getSpaceId(), actor.userId());
        requireActiveSpace(spaceContext);

        TaskEntity locked = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> ApiException.notFound("请求的任务不存在或当前不可见"));

        if (locked.getStatus().isTerminal()) {
            throw ApiException.invalidState(
                    "任务已处于终态（" + locked.getStatus() + "），无法登记取消请求",
                    List.of(new ErrorDetail("status", "TASK_ALREADY_TERMINAL", "TERMINAL_TASK_IMMUTABLE", "终态任务不可取消"))
            );
        }

        Instant now = Instant.now();
        boolean firstRequest = !locked.isCancelRequested();
        locked.markCancelRequested(now);
        taskRepository.saveAndFlush(locked);

        if (firstRequest) {
            auditService.record(
                    actor.userId(),
                    "TASK_CANCEL_REQUESTED",
                    "TASK",
                    locked.getId(),
                    locked.getSpaceId(),
                    Map.of(
                            "currentStatus", locked.getStatus().name(),
                            "remoteCancelSupported", false,
                            "remoteCancelStatus", "NOT_SUPPORTED_BY_AGENT_CONTRACT"
                    )
            );
        }

        return new TaskCancelResponse(
                locked.getId(),
                locked.getStatus(),
                locked.isCancelRequested(),
                locked.getCancelRequestedAt(),
                false,
                "NOT_SUPPORTED_BY_AGENT_CONTRACT",
                "平台已记录本地取消请求意图；当前 KnowledgeWeaver 外部契约（kw-external-v1）未定义远程取消，故不保证远端中断且未将任务伪标为已取消。"
        );
    }

    private enum ResumeMode {
        SNAPSHOT_FALLBACK,
        REPLAY_ALL,
        INCREMENTAL
    }

    private record SseReplayBatch(
            TaskStatus status,
            ExecutionMode executionMode,
            Instant updatedAt,
            ResumeMode mode,
            Long cursor,
            List<TaskEventEntity> events,
            TaskResponse terminalSnapshotView
    ) {
    }

    /**
     * Streams durable TaskEvents via SSE with initial task.snapshot and Last-Event-ID / afterSeq resume.
     * Deliberately runs without an outer DB transaction so network I/O never holds a DB connection
     * and fresh post-register reads never observe stale Hibernate L1 cache state.
     */
    public SseEmitter streamTaskEvents(
            ActorPrincipal actor,
            UUID taskId,
            String lastEventIdHeader,
            Long afterSeqParam
    ) {
        return streamTaskEvents(actor, taskId, lastEventIdHeader, afterSeqParam, null, new SseEmitter(SSE_TIMEOUT_MS));
    }

    SseEmitter streamTaskEvents(
            ActorPrincipal actor,
            UUID taskId,
            String lastEventIdHeader,
            Long afterSeqParam,
            Runnable beforeRegisterHook,
            SseEmitter customEmitter
    ) {
        validateResumeInputs(lastEventIdHeader, afterSeqParam);
        // Step 1: Authorize in a short read-only transaction that closes immediately.
        freshReadOnlyTx.executeWithoutResult(status -> requireReadableTask(taskId, actor.userId()));
        if (beforeRegisterHook != null) {
            beforeRegisterHook.run();
        }

        SseEmitter emitter = customEmitter != null ? customEmitter : new SseEmitter(SSE_TIMEOUT_MS);
        // Step 2: Register in replay mode BEFORE reading the fresh committed log so concurrent
        // afterCommit broadcasts are buffered instead of lost.
        TaskSseBroadcaster.SubscriberState sub = sseBroadcaster.registerForReplay(taskId, emitter);
        try {
            // Step 3: Load fresh committed task status + event range in an isolated read-only tx.
            SseReplayBatch batch = freshReadOnlyTx.execute(tx -> loadSseReplayBatch(taskId, lastEventIdHeader, afterSeqParam));
            if (batch == null) {
                throw ApiException.notFound("请求的任务不存在或当前不可见");
            }

            // Step 4: Replay outside any DB transaction, serialized per-subscriber.
            if (batch.mode() == ResumeMode.INCREMENTAL && batch.cursor() != null) {
                // Initialize confirmed client watermark even when replay list is empty (S01).
                sseBroadcaster.replayedThrough(taskId, emitter, batch.cursor());
            } else if (batch.mode() == ResumeMode.SNAPSHOT_FALLBACK) {
                TaskResponse view = batch.terminalSnapshotView();
                TaskSnapshotEventPayload snapshot = new TaskSnapshotEventPayload(
                        taskId,
                        batch.status(),
                        batch.executionMode(),
                        snapshotCursor(batch.status(), batch.events()),
                        view == null ? null : view.result(),
                        view == null ? null : view.error(),
                        batch.updatedAt()
                );
                String snapshotFrameId = batch.events().isEmpty()
                        ? TaskEventEntity.formatEventId(1L)
                        : batch.events().getFirst().getEventId();
                Long snapshotSeq = batch.events().isEmpty()
                        ? null
                        : batch.events().getFirst().getEventSeq();
                sseBroadcaster.sendReplayFrame(
                        taskId,
                        sub,
                        snapshotFrameId,
                        "task.snapshot",
                        TaskJson.write(objectMapper, snapshot),
                        snapshotSeq
                );
            }

            for (TaskEventEntity event : batch.events()) {
                if (batch.mode() == ResumeMode.SNAPSHOT_FALLBACK && event.getEventSeq() == 1L) {
                    continue;
                }
                sseBroadcaster.sendReplayFrame(
                        taskId,
                        sub,
                        event.getEventId(),
                        event.getSseEventType(),
                        event.getPayloadJson(),
                        event.getEventSeq()
                );
            }

            TaskEventEntity last = batch.events().isEmpty() ? null : batch.events().getLast();
            boolean terminal = batch.status().isTerminal()
                    || (last != null && last.getStatus() != null && last.getStatus().isTerminal());
            sseBroadcaster.finishReplay(taskId, sub, terminal);
        } catch (IOException ex) {
            sseBroadcaster.remove(taskId, emitter);
            emitter.completeWithError(ex);
        } catch (RuntimeException ex) {
            sseBroadcaster.remove(taskId, emitter);
            throw ex;
        }

        return emitter;
    }

    private SseReplayBatch loadSseReplayBatch(UUID taskId, String lastEventIdHeader, Long afterSeqParam) {
        TaskEntity freshTask = taskRepository.findById(taskId)
                .orElseThrow(() -> ApiException.notFound("请求的任务不存在或当前不可见"));
        long maxSeq = taskEventRepository.findMaxEventSeq(taskId);
        ResumeMode mode;
        Long cursor;

        if (afterSeqParam != null) {
            if (afterSeqParam == 0L) {
                mode = ResumeMode.REPLAY_ALL;
                cursor = 0L;
            } else if (afterSeqParam <= maxSeq) {
                mode = ResumeMode.INCREMENTAL;
                cursor = afterSeqParam;
            } else {
                // Unified out-of-range fallback: never treat a future sequence as confirmed.
                mode = ResumeMode.SNAPSHOT_FALLBACK;
                cursor = null;
            }
        } else {
            Long parsedHeader = parseValidHeaderCursor(lastEventIdHeader, maxSeq);
            if (parsedHeader != null) {
                mode = ResumeMode.INCREMENTAL;
                cursor = parsedHeader;
            } else {
                mode = ResumeMode.SNAPSHOT_FALLBACK;
                cursor = null;
            }
        }

        List<TaskEventEntity> events = switch (mode) {
            case SNAPSHOT_FALLBACK -> taskEventRepository.findByTaskIdOrderByEventSeqAsc(taskId);
            case REPLAY_ALL -> taskEventRepository.findByTaskIdAndEventSeqGreaterThanOrderByEventSeqAsc(taskId, 0L);
            case INCREMENTAL -> taskEventRepository.findByTaskIdAndEventSeqGreaterThanOrderByEventSeqAsc(taskId, cursor);
        };
        TaskResponse terminalView = (mode == ResumeMode.SNAPSHOT_FALLBACK && freshTask.getStatus().isTerminal())
                ? taskQueryRepository.toTaskResponse(freshTask)
                : null;
        return new SseReplayBatch(
                freshTask.getStatus(),
                freshTask.getExecutionMode(),
                freshTask.getUpdatedAt(),
                mode,
                cursor,
                events,
                terminalView
        );
    }

    @Transactional(readOnly = true)
    public TaskEntity requireReadableTask(UUID taskId, UUID userId) {
        TaskEntity task = taskRepository.findById(taskId)
                .orElseThrow(() -> ApiException.notFound("请求的任务不存在或当前不可见"));
        spaceAuthorizationService.requireMember(task.getSpaceId(), userId);
        return task;
    }

    protected TaskResponse createTaskAndOutboxAtomically(
            ActorPrincipal actor,
            UUID spaceId,
            ValidatedTaskSubmission validated
    ) {
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(spaceId, actor.userId());
        requireActiveSpace(spaceContext);

        Instant now = Instant.now();
        if (validated.sessionId() != null) {
            SessionEntity session = sessionRepository.findByIdForUpdate(validated.sessionId())
                    .filter(s -> s.getSpaceId().equals(spaceId))
                    .orElseThrow(() -> ApiException.notFound("请求的会话不存在或当前不可见"));
            if (session.getStatus() != com.knowsphere.session.SessionStatus.ACTIVE) {
                throw ApiException.invalidState(
                        "目标会话处于已归档状态，不允许追加任务",
                        List.of(new ErrorDetail("sessionId", "SESSION_ARCHIVED", "ARCHIVED_SESSION_IMMUTABLE", "会话已归档"))
                );
            }
            session.touch(now);
            sessionRepository.saveAndFlush(session);
        }

        for (UUID kbId : validated.knowledgeBaseIds()) {
            knowledgeBaseService.requireActiveKnowledgeBaseInSpace(kbId, spaceId);
        }

        UUID taskId = UUID.randomUUID();
        UUID correlationId = UUID.randomUUID();
        ExecutionMode executionMode = agentPort.executionMode();

        String kbIdsJson = TaskJson.write(objectMapper, validated.knowledgeBaseIds());
        String focusHintsJson = TaskJson.write(objectMapper, validated.focusHints());

        TaskEntity task = new TaskEntity(
                taskId,
                spaceId,
                validated.sessionId(),
                actor.userId(),
                validated.operation(),
                kbIdsJson,
                validated.question(),
                focusHintsJson,
                TaskStatus.QUEUED,
                executionMode,
                correlationId,
                false,
                null,
                null,
                null,
                null,
                null,
                now,
                now,
                null
        );
        taskRepository.saveAndFlush(task);

        int ordinal = 0;
        for (UUID kbId : validated.knowledgeBaseIds()) {
            TaskKnowledgeBaseEntity tkb = new TaskKnowledgeBaseEntity(
                    UUID.randomUUID(),
                    taskId,
                    kbId,
                    spaceId,
                    ordinal++
            );
            taskKnowledgeBaseRepository.saveAndFlush(tkb);
        }

        // Persist initial durable TaskEvent (seq=1, evt_0001, TASK_CREATED / task.snapshot)
        String initialEventId = TaskEventEntity.formatEventId(1L);
        TaskSnapshotEventPayload initialSnapshotPayload = new TaskSnapshotEventPayload(
                taskId,
                TaskStatus.QUEUED,
                executionMode,
                initialEventId,
                null,
                null,
                now
        );
        String snapshotJson = TaskJson.write(objectMapper, initialSnapshotPayload);
        TaskEventEntity initialEvent = new TaskEventEntity(
                UUID.randomUUID(),
                taskId,
                1L,
                initialEventId,
                "task.snapshot",
                "TASK_CREATED",
                TaskStatus.QUEUED,
                null,
                null,
                null,
                null,
                snapshotJson,
                "platform.task.api",
                "task.created:" + taskId,
                now
        );
        taskEventRepository.saveAndFlush(initialEvent);

        // Persist Transactional OutboxMessage in the exact same database transaction.
        // Payload remains platform-internal and opaque (no raw question/secret persisted in outbox).
        OutboxMessageEntity outboxMessage = outboxService.enqueueInTransaction(
                AGGREGATE_TYPE_TASK,
                taskId,
                spaceId,
                LOGICAL_TYPE_TASK_SUBMITTED,
                correlationId,
                "task:" + taskId,
                Map.of(
                        "platformInternalEnvelopeVersion", 1,
                        "taskId", taskId.toString(),
                        "spaceId", spaceId.toString(),
                        "operation", validated.operation().name(),
                        "knowledgeBaseCount", validated.knowledgeBaseIds().size(),
                        "requireActiveResourceScope", true,
                        "executionMode", executionMode.name(),
                        "agentContractStatus", executionMode == ExecutionMode.KNOWLEDGEWEAVER ? "CONFIRMED_BOTH" : "NONE/TBD"
                )
        );

        auditService.record(
                actor.userId(),
                "TASK_CREATED",
                "TASK",
                taskId,
                spaceId,
                Map.of(
                        "operation", validated.operation().name(),
                        "knowledgeBaseCount", validated.knowledgeBaseIds().size(),
                        "executionMode", executionMode.name(),
                        "correlationId", correlationId.toString(),
                        "outboxMessageId", outboxMessage.getId().toString()
                )
        );

        UUID outboxId = outboxMessage.getId();
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    agentPort.onTaskQueued(taskId, outboxId);
                }
            });
        }

        TaskInput responseInput = new TaskInput(
                validated.question(),
                validated.focusHints().isEmpty() ? null : validated.focusHints()
        );
        return new TaskResponse(
                taskId,
                spaceId,
                validated.sessionId(),
                actor.userId(),
                validated.operation(),
                validated.knowledgeBaseIds(),
                responseInput,
                TaskStatus.QUEUED,
                executionMode,
                correlationId,
                TaskLinks.forTask(taskId),
                null,
                null,
                now,
                now,
                null
        );
    }

    private ValidatedTaskSubmission validateAndNormalizeRequest(
            UUID spaceId,
            CreateTaskRequest rawRequest
    ) {
        if (rawRequest.operation() == null) {
            throw ApiException.invalidArgument(
                    "operation 不能为空",
                    List.of(new ErrorDetail("operation", "REQUIRED", "OPERATION_REQUIRED", "请指定 QNA 或 INVESTIGATION"))
            );
        }
        if (rawRequest.knowledgeBaseIds() == null || rawRequest.knowledgeBaseIds().isEmpty()) {
            throw ApiException.invalidArgument(
                    "knowledgeBaseIds 不能为空且至少包含 1 个知识库",
                    List.of(new ErrorDetail("knowledgeBaseIds", "MIN_ITEMS", "KNOWLEDGE_BASES_REQUIRED", "请至少选择 1 个知识库"))
            );
        }
        if (rawRequest.knowledgeBaseIds().size() > 20) {
            throw ApiException.invalidArgument(
                    "knowledgeBaseIds 数量不能超过 20 个",
                    List.of(new ErrorDetail("knowledgeBaseIds", "MAX_ITEMS_EXCEEDED", "TOO_MANY_KNOWLEDGE_BASES", "单次任务最多选择 20 个知识库"))
            );
        }

        Set<UUID> uniqueKbIds = new LinkedHashSet<>();
        for (UUID kbId : rawRequest.knowledgeBaseIds()) {
            if (kbId == null) {
                throw ApiException.invalidArgument(
                        "knowledgeBaseIds 不能包含空元素",
                        List.of(new ErrorDetail("knowledgeBaseIds", "NULL_ELEMENT", "INVALID_KNOWLEDGE_BASE_ID", "知识库 ID 不能为空"))
                );
            }
            if (!uniqueKbIds.add(kbId)) {
                throw ApiException.invalidArgument(
                        "knowledgeBaseIds 不能包含重复的知识库 ID",
                        List.of(new ErrorDetail("knowledgeBaseIds", "DUPLICATE_ELEMENT", "DUPLICATE_KNOWLEDGE_BASE_ID", "请勿重复传入相同知识库 ID"))
                );
            }
            KnowledgeBaseEntity kb = knowledgeBaseService.requireKnowledgeBaseInSpace(kbId, spaceId);
            knowledgeBaseService.requireActiveKnowledgeBase(kb);
        }

        if (rawRequest.sessionId() != null) {
            sessionService.requireActiveSessionInSpace(rawRequest.sessionId(), spaceId);
        }

        if (rawRequest.input() == null || rawRequest.input().question() == null) {
            throw ApiException.invalidArgument(
                    "input.question 不能为空",
                    List.of(new ErrorDetail("input.question", "REQUIRED", "QUESTION_REQUIRED", "请输入问题或调查目标"))
            );
        }
        String trimmedQuestion = rawRequest.input().question().trim();
        if (trimmedQuestion.isEmpty() || trimmedQuestion.length() > 4000) {
            throw ApiException.invalidArgument(
                    "input.question 长度必须在 1 到 4000 个字符之间",
                    List.of(new ErrorDetail("input.question", "INVALID_LENGTH", "INVALID_QUESTION_LENGTH", "问题长度不合法"))
            );
        }

        List<String> normalizedHints = new ArrayList<>();
        if (rawRequest.input().focusHints() != null) {
            if (rawRequest.input().focusHints().size() > 10) {
                throw ApiException.invalidArgument(
                        "input.focusHints 数量不能超过 10 个",
                        List.of(new ErrorDetail("input.focusHints", "MAX_ITEMS_EXCEEDED", "TOO_MANY_FOCUS_HINTS", "focusHints 最多允许 10 项"))
                );
            }
            for (String hint : rawRequest.input().focusHints()) {
                if (hint == null) {
                    throw ApiException.invalidArgument(
                            "input.focusHints 不能包含空元素",
                            List.of(new ErrorDetail("input.focusHints", "NULL_ELEMENT", "INVALID_FOCUS_HINT", "focusHints 元素不能为空"))
                    );
                }
                String trimmedHint = hint.trim();
                if (trimmedHint.isEmpty() || trimmedHint.length() > 200) {
                    throw ApiException.invalidArgument(
                            "input.focusHints 单项长度必须在 1 到 200 个字符之间",
                            List.of(new ErrorDetail("input.focusHints", "INVALID_LENGTH", "INVALID_FOCUS_HINT", "focusHints 单项长度不合法"))
                    );
                }
                normalizedHints.add(trimmedHint);
            }
        }

        return new ValidatedTaskSubmission(
                rawRequest.operation(),
                List.copyOf(uniqueKbIds),
                rawRequest.sessionId(),
                trimmedQuestion,
                List.copyOf(normalizedHints)
        );
    }

    static String snapshotCursor(TaskStatus status, List<TaskEventEntity> events) {
        for (TaskEventEntity event : events.reversed()) {
            if (event.getStatus() == status) return event.getEventId();
        }
        return TaskEventEntity.formatEventId(1L);
    }

    private void validateResumeInputs(String lastEventIdHeader, Long afterSeqParam) {
        if (afterSeqParam != null && afterSeqParam < 0L) {
            throw ApiException.invalidArgument(
                    "afterSeq 不能为负数",
                    List.of(new ErrorDetail("afterSeq", "MINIMUM_VIOLATION", "INVALID_AFTER_SEQ", "afterSeq 必须大于或等于 0"))
            );
        }
        if (lastEventIdHeader != null && lastEventIdHeader.trim().length() > 128) {
            throw ApiException.invalidArgument(
                    "Last-Event-ID 长度不能超过 128 个字符",
                    List.of(new ErrorDetail("Last-Event-ID", "MAX_LENGTH_EXCEEDED", "INVALID_LAST_EVENT_ID", "Last-Event-ID 过长"))
            );
        }
    }

    private Long parseValidHeaderCursor(String lastEventIdHeader, long maxSeq) {
        if (lastEventIdHeader == null || lastEventIdHeader.isBlank()) {
            return null;
        }
        Matcher matcher = EVENT_ID_PATTERN.matcher(lastEventIdHeader.trim());
        if (!matcher.matches()) {
            return null;
        }
        try {
            long parsed = Long.parseLong(matcher.group(1));
            return (parsed >= 1L && parsed <= maxSeq) ? parsed : null;
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private void requireActiveSpace(SpaceAuthorizationService.SpaceAccessContext spaceContext) {
        if (spaceContext.space().getStatus() != SpaceStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "空间处于已归档状态，不允许发起或操作任务",
                    List.of(new ErrorDetail("spaceId", "SPACE_ARCHIVED", "ARCHIVED_SPACE", "空间已归档"))
            );
        }
    }

    public record ValidatedTaskSubmission(
            TaskOperation operation,
            List<UUID> knowledgeBaseIds,
            UUID sessionId,
            String question,
            List<String> focusHints
    ) {
    }
}
