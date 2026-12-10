package com.knowsphere.messaging;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.resource.AgentSyncStatus;
import com.knowsphere.resource.ResourceEntity;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceStatus;
import com.knowsphere.session.SessionEntity;
import com.knowsphere.session.SessionRepository;
import com.knowsphere.task.ResultReferenceEntity;
import com.knowsphere.task.ResultReferenceRepository;
import com.knowsphere.task.ResultStatusDetail;
import com.knowsphere.task.TaskEntity;
import com.knowsphere.task.TaskRepository;
import com.knowsphere.task.TaskResultEntity;
import com.knowsphere.task.TaskResultRepository;
import com.knowsphere.task.TaskStatus;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.data.domain.PageRequest;

/**
 * RabbitMQ implementation of {@link OutboxTransportPort} using publisher confirms.
 */
public class RabbitMqOutboxTransport implements OutboxTransportPort {

    private static final int MAX_SCAN_TASKS = 40;
    private static final Set<String> RESOURCE_SYNC_LOGICAL_TYPES = Set.of(
            "RESOURCE_UPLOADED",
            "RESOURCE_DELETED",
            "GIT_REPOSITORY_SYNC",
            "GIT_REPOSITORY_REFRESH"
    );
    private static final TypeReference<List<UUID>> UUID_LIST_TYPE = new TypeReference<>() {};

    private static final class ScopeResolutionException extends RuntimeException {
        ScopeResolutionException(String message, Throwable cause) {
            super(message, cause);
        }

        ScopeResolutionException(String message) {
            super(message);
        }
    }

    private final KnowSphereMessagingProperties props;
    private final RabbitTemplate rabbitTemplate;
    private final ObjectMapper objectMapper;
    private final TaskRepository taskRepository;
    private final TaskResultRepository taskResultRepository;
    private final SessionRepository sessionRepository;
    private final SessionContextSummaryService sessionContextSummaryService;
    private final ResourceRepository resourceRepository;
    private final ResultReferenceRepository resultReferenceRepository;

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper
    ) {
        this(props, rabbitTemplate, objectMapper, null, null, null, null, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository
    ) {
        this(props, rabbitTemplate, objectMapper, taskRepository, null, null, null, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository
    ) {
        this(props, rabbitTemplate, objectMapper, taskRepository, taskResultRepository, null, null, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository,
            SessionRepository sessionRepository
    ) {
        this(props, rabbitTemplate, objectMapper, taskRepository, taskResultRepository, sessionRepository, null, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository,
            SessionRepository sessionRepository,
            SessionContextSummaryService sessionContextSummaryService,
            ResourceRepository resourceRepository
    ) {
        this(
                props,
                rabbitTemplate,
                objectMapper,
                taskRepository,
                taskResultRepository,
                sessionRepository,
                sessionContextSummaryService,
                resourceRepository,
                null
        );
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository,
            SessionRepository sessionRepository,
            SessionContextSummaryService sessionContextSummaryService,
            ResourceRepository resourceRepository,
            ResultReferenceRepository resultReferenceRepository
    ) {
        this.props = props;
        this.rabbitTemplate = rabbitTemplate;
        this.objectMapper = objectMapper;
        this.taskRepository = taskRepository;
        this.taskResultRepository = taskResultRepository;
        this.sessionRepository = sessionRepository;
        this.sessionContextSummaryService = sessionContextSummaryService;
        this.resourceRepository = resourceRepository;
        this.resultReferenceRepository = resultReferenceRepository;
        if (this.rabbitTemplate != null) {
            this.rabbitTemplate.setMandatory(true);
        }
    }

    @Override
    public boolean isEnabled() {
        return props.isEnabled()
                && "amqp".equalsIgnoreCase(props.getTransport())
                && props.isOutboundTargetConfigured();
    }

    @Override
    public PublishResult publish(PlatformMessageEnvelope envelope) {
        if (!isEnabled()) {
            return PublishResult.of(PublishResult.Outcome.UNROUTABLE, "AMQP transport disabled or unconfigured");
        }
        try {
            PlatformMessageEnvelope wireEnvelope = enrichForWire(envelope);
            byte[] payload = objectMapper.writeValueAsString(wireEnvelope).getBytes(StandardCharsets.UTF_8);
            Message message = MessageBuilder.withBody(payload)
                    .setContentType(MessageProperties.CONTENT_TYPE_JSON)
                    .setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                    .setMessageId(envelope.messageId())
                    .setCorrelationId(envelope.correlationId() != null ? envelope.correlationId().toString() : UUID.randomUUID().toString())
                    .build();

            CorrelationData correlation = new CorrelationData(envelope.messageId());
            String routingKey = resolveRoutingKey(wireEnvelope);
            rabbitTemplate.send(props.getExchange(), routingKey, message, correlation);
            CorrelationData.Confirm confirm = correlation.getFuture()
                    .get(Math.max(100L, props.getConfirmTimeout().toMillis()), TimeUnit.MILLISECONDS);
            if (confirm == null) {
                return PublishResult.of(PublishResult.Outcome.TIMEOUT, "Null publisher confirm");
            }
            if (correlation.getReturned() != null) {
                var ret = correlation.getReturned();
                return PublishResult.of(
                        PublishResult.Outcome.UNROUTABLE,
                        "Returned by broker: " + ret.getReplyCode() + " " + ret.getReplyText()
                );
            }
            if (confirm.isAck()) {
                return PublishResult.ack();
            }
            return PublishResult.of(PublishResult.Outcome.NACK, confirm.getReason());
        } catch (ScopeResolutionException ex) {
            return PublishResult.of(PublishResult.Outcome.NACK, "SCOPE_RESOLUTION_FAILED: " + ex.getMessage());
        } catch (java.util.concurrent.TimeoutException ex) {
            return PublishResult.of(PublishResult.Outcome.TIMEOUT, ex.getMessage());
        } catch (Exception ex) {
            return PublishResult.of(PublishResult.Outcome.NACK, ex.getClass().getSimpleName() + ": " + ex.getMessage());
        }
    }

    private String resolveRoutingKey(PlatformMessageEnvelope envelope) {
        String configured = props.getRoutingKey();
        if (envelope.logicalType() != null
                && RESOURCE_SYNC_LOGICAL_TYPES.contains(envelope.logicalType())
                && configured != null
                && configured.startsWith("kw.command.")) {
            return "kw.command.resource.sync";
        }
        return configured;
    }

    private PlatformMessageEnvelope enrichForWire(PlatformMessageEnvelope envelope) {
        if (taskRepository == null
                || envelope.taskId() == null
                || (envelope.logicalType() != null && RESOURCE_SYNC_LOGICAL_TYPES.contains(envelope.logicalType()))) {
            return new PlatformMessageEnvelope(
                    envelope.schemaVersion(),
                    PlatformMessageEnvelope.CONTRACT_STATUS_CONFIRMED_BOTH,
                    envelope.messageId(),
                    envelope.outboxMessageId(),
                    envelope.taskId(),
                    envelope.spaceId(),
                    envelope.logicalType(),
                    envelope.traceId(),
                    envelope.correlationId(),
                    envelope.payloadRef(),
                    envelope.opaquePayloadJson(),
                    envelope.createdAt()
            );
        }
        TaskEntity task;
        try {
            task = taskRepository.findById(envelope.taskId()).orElse(null);
        } catch (RuntimeException ex) {
            throw new ScopeResolutionException("Failed to load task " + envelope.taskId() + " for scope resolution", ex);
        }
        if (task == null) {
            if (requiresActiveResourceScope(envelope.opaquePayloadJson())) {
                throw new ScopeResolutionException("Task " + envelope.taskId() + " not found for active scope resolution");
            }
            return new PlatformMessageEnvelope(
                    envelope.schemaVersion(),
                    PlatformMessageEnvelope.CONTRACT_STATUS_CONFIRMED_BOTH,
                    envelope.messageId(),
                    envelope.outboxMessageId(),
                    envelope.taskId(),
                    envelope.spaceId(),
                    envelope.logicalType(),
                    envelope.traceId(),
                    envelope.correlationId(),
                    envelope.payloadRef(),
                    envelope.opaquePayloadJson(),
                    envelope.createdAt()
            );
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        if (envelope.opaquePayloadJson() != null && !envelope.opaquePayloadJson().isBlank()) {
            try {
                payload.putAll(objectMapper.readValue(
                        envelope.opaquePayloadJson(),
                        new TypeReference<Map<String, Object>>() {}
                ));
            } catch (Exception ex) {
                throw new ScopeResolutionException("Failed to parse task outbox payload JSON", ex);
            }
        }
        if (task.getInputQuestion() != null && !task.getInputQuestion().isBlank()) {
            payload.put("question", task.getInputQuestion());
        }
        Set<UUID> currentActiveResourceIds = null;
        if (task.getKnowledgeBaseIdsJson() != null && !task.getKnowledgeBaseIdsJson().isBlank()) {
            payload.put("knowledgeBaseIdsJson", task.getKnowledgeBaseIdsJson());
            currentActiveResourceIds = enrichMappedKwSources(task, payload);
        } else if (Boolean.TRUE.equals(payload.get("requireActiveResourceScope"))) {
            throw new ScopeResolutionException("Task " + task.getId() + " missing knowledgeBaseIdsJson");
        }
        if (task.getSessionId() != null) {
            payload.put("sessionId", task.getSessionId().toString());
            try {
                SessionContextResult ctxResult = loadSessionContextWindow(task, currentActiveResourceIds);
                SessionContextCompactor.ContextWindow window = ctxResult.window();
                if (ctxResult.scopeChanged()) {
                    payload.put("scopeChanged", true);
                }
                if (!window.recentMessages().isEmpty()) {
                    payload.put("conversationHistory", window.recentMessages());
                }
                if (window.effectiveSummary() != null && !window.effectiveSummary().isBlank()) {
                    payload.put("conversationSummary", window.effectiveSummary());
                }
                if (!window.turnsToCompress().isEmpty()) {
                    payload.put("turnsToCompress", window.turnsToCompress());
                    if (window.persistedSummary() != null && !window.persistedSummary().isBlank()) {
                        payload.put("previousConversationSummary", window.persistedSummary());
                    }
                    if (window.newlyCoveredUntil() != null) {
                        payload.put("summaryCoveredUntil", window.newlyCoveredUntil().toString());
                    }
                    if (window.totalCoveredTurns() > 0) {
                        payload.put("summaryCoveredTurns", window.totalCoveredTurns());
                    }
                }
            } catch (RuntimeException ignored) {
                // Session memory enrichment is fail-open; authoritative resource scope remains fail-closed.
            }
        }
        try {
            return new PlatformMessageEnvelope(
                    envelope.schemaVersion(),
                    PlatformMessageEnvelope.CONTRACT_STATUS_CONFIRMED_BOTH,
                    envelope.messageId(),
                    envelope.outboxMessageId(),
                    envelope.taskId(),
                    envelope.spaceId(),
                    envelope.logicalType(),
                    envelope.traceId(),
                    envelope.correlationId(),
                    envelope.payloadRef(),
                    objectMapper.writeValueAsString(payload),
                    envelope.createdAt()
            );
        } catch (Exception ex) {
            throw new ScopeResolutionException("Failed to serialize enriched task envelope", ex);
        }
    }

    private boolean requiresActiveResourceScope(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) {
            return false;
        }
        try {
            return objectMapper.readTree(rawJson).path("requireActiveResourceScope").asBoolean(false);
        } catch (Exception ignored) {
            return false;
        }
    }

    private record SessionContextResult(
            SessionContextCompactor.ContextWindow window,
            boolean scopeChanged
    ) {
    }

    private Set<UUID> parseKbIdSet(String kbIdsJson) {
        if (kbIdsJson == null || kbIdsJson.isBlank()) {
            return Set.of();
        }
        try {
            List<UUID> list = objectMapper.readValue(kbIdsJson, UUID_LIST_TYPE);
            return list == null ? Set.of() : new LinkedHashSet<>(list);
        } catch (Exception ignored) {
            return Set.of();
        }
    }

    private SessionContextResult loadSessionContextWindow(
            TaskEntity currentTask,
            Set<UUID> currentActiveResourceIds
    ) {
        if (taskRepository == null
                || taskResultRepository == null
                || currentTask.getSessionId() == null
                || currentTask.getSpaceId() == null
                || currentTask.getCreatedAt() == null) {
            return new SessionContextResult(
                    new SessionContextCompactor.ContextWindow("", "", List.of(), List.of(), null, 0),
                    false
            );
        }
        SessionEntity session = sessionRepository != null
                ? sessionRepository.findById(currentTask.getSessionId()).orElse(null)
                : null;
        String existingSummary = session != null ? session.getContextSummary() : null;
        Instant existingCoveredUntil = session != null ? session.getSummaryCoveredUntil() : null;
        int existingCoveredTurns = session != null ? session.getSummaryCoveredTurns() : 0;

        List<TaskEntity> recentDesc = taskRepository.findRecentSessionTasksByStatus(
                currentTask.getSpaceId(),
                currentTask.getSessionId(),
                TaskStatus.SUCCEEDED,
                currentTask.getId(),
                currentTask.getCreatedAt(),
                PageRequest.of(0, MAX_SCAN_TASKS)
        );
        if (recentDesc == null || recentDesc.isEmpty()) {
            String clean = SessionContextCompactor.normalizeSummary(existingSummary);
            return new SessionContextResult(
                    new SessionContextCompactor.ContextWindow(
                            clean, clean, List.of(), List.of(), existingCoveredUntil, existingCoveredTurns),
                    !clean.isBlank()
            );
        }
        Set<UUID> currentKbSet = parseKbIdSet(currentTask.getKnowledgeBaseIdsJson());
        boolean scopeChanged = recentDesc.size() >= MAX_SCAN_TASKS
                && existingSummary != null
                && !existingSummary.isBlank();

        List<TaskEntity> chronological = new ArrayList<>(recentDesc);
        Collections.reverse(chronological);
        List<SessionContextCompactor.PriorTurn> validTurns = new ArrayList<>();
        List<UUID> validPriorTaskIds = new ArrayList<>();
        for (TaskEntity prior : chronological) {
            TaskResultEntity result = taskResultRepository.findByTaskId(prior.getId()).orElse(null);
            if (result != null && result.getStatusDetail() == ResultStatusDetail.INSUFFICIENT) {
                continue;
            }
            if (!scopeChanged && !currentKbSet.isEmpty()) {
                Set<UUID> priorKbSet = parseKbIdSet(prior.getKnowledgeBaseIdsJson());
                if (!priorKbSet.isEmpty() && !currentKbSet.containsAll(priorKbSet)) {
                    scopeChanged = true;
                }
            }
            validPriorTaskIds.add(prior.getId());
            validTurns.add(new SessionContextCompactor.PriorTurn(
                    prior.getCreatedAt(),
                    prior.getInputQuestion(),
                    result != null ? result.getSummary() : ""
            ));
        }

        // Detect resource-level scope narrowing (e.g., archiving or deleting a previously cited
        // resource within the same knowledge base) so KW runs strict memory-stripped verification.
        if (!scopeChanged && currentActiveResourceIds != null) {
            if (resultReferenceRepository != null && !validPriorTaskIds.isEmpty()) {
                List<ResultReferenceEntity> priorRefs =
                        resultReferenceRepository.findByTaskIdInOrderByTaskIdAscOrdinalAsc(validPriorTaskIds);
                if (priorRefs != null) {
                    for (ResultReferenceEntity ref : priorRefs) {
                        if (ref.getResourceId() != null && !currentActiveResourceIds.contains(ref.getResourceId())) {
                            scopeChanged = true;
                            break;
                        }
                    }
                }
            }
            if (!scopeChanged
                    && resourceRepository != null
                    && !currentKbSet.isEmpty()
                    && (existingSummary != null && !existingSummary.isBlank()
                            || resultReferenceRepository == null)) {
                boolean hasInactiveResources = resourceRepository.existsBySpaceIdAndKnowledgeBaseIdInAndStatusIn(
                        currentTask.getSpaceId(),
                        currentKbSet,
                        List.of(ResourceStatus.ARCHIVED, ResourceStatus.DELETED)
                );
                if (hasInactiveResources) {
                    scopeChanged = true;
                }
            }
        }

        SessionContextCompactor.ContextWindow window = SessionContextCompactor.buildWindow(
                validTurns,
                existingSummary,
                existingCoveredUntil,
                existingCoveredTurns
        );

        // Persist deterministic fallback summary immediately in an isolated REQUIRES_NEW transaction
        // when older turns spill out of the verbatim window, so long sessions stay bounded even if KW
        // LLM summarization is offline or skipped.
        if (session != null && !window.turnsToCompress().isEmpty()) {
            Instant now = Instant.now();
            if (sessionContextSummaryService != null) {
                sessionContextSummaryService.persistSummary(
                        session.getId(),
                        window.effectiveSummary(),
                        window.newlyCoveredUntil(),
                        window.totalCoveredTurns(),
                        now
                );
            } else {
                session.updateContextSummary(
                        window.effectiveSummary(),
                        window.newlyCoveredUntil(),
                        window.totalCoveredTurns(),
                        now
                );
                sessionRepository.saveAndFlush(session);
            }
        }
        return new SessionContextResult(window, scopeChanged);
    }

    private Set<UUID> enrichMappedKwSources(TaskEntity task, Map<String, Object> payload) {
        if (resourceRepository == null) {
            if (Boolean.TRUE.equals(payload.get("requireActiveResourceScope"))) {
                throw new ScopeResolutionException("ResourceRepository unavailable while requireActiveResourceScope=true");
            }
            return null;
        }
        if (task.getSpaceId() == null) {
            throw new ScopeResolutionException("Task " + task.getId() + " missing spaceId");
        }
        List<UUID> kbIds;
        try {
            kbIds = objectMapper.readValue(task.getKnowledgeBaseIdsJson(), UUID_LIST_TYPE);
        } catch (Exception ex) {
            throw new ScopeResolutionException("Invalid knowledgeBaseIdsJson for task " + task.getId(), ex);
        }
        if (kbIds == null || kbIds.isEmpty()) {
            throw new ScopeResolutionException("Empty knowledgeBaseIdsJson for task " + task.getId());
        }
        List<ResourceEntity> activeResources;
        try {
            activeResources = resourceRepository.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                    task.getSpaceId(),
                    kbIds,
                    List.of(ResourceStatus.DELETED, ResourceStatus.ARCHIVED)
            );
        } catch (RuntimeException ex) {
            throw new ScopeResolutionException(
                    "Database lookup failed while resolving active resources for task " + task.getId(), ex);
        }
        Set<UUID> activeResourceUuidSet = new LinkedHashSet<>();
        Set<String> activeResourceIds = new LinkedHashSet<>();
        Set<String> kwSourceIds = new LinkedHashSet<>();
        Map<String, Map<String, Object>> metaByKwId = new LinkedHashMap<>();
        if (activeResources != null) {
            for (ResourceEntity res : activeResources) {
                if (res.getAgentSyncStatus() == AgentSyncStatus.NOT_APPLICABLE) {
                    continue;
                }
                activeResourceUuidSet.add(res.getId());
                activeResourceIds.add(res.getId().toString());
                String kwId = res.getExternalSourceId();
                if (kwId == null || kwId.isBlank()) {
                    continue;
                }
                String cleanKwId = kwId.trim();
                kwSourceIds.add(cleanKwId);
                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("knowledgeBaseId", res.getKnowledgeBaseId().toString());
                meta.put("resourceId", res.getId().toString());
                meta.put("displayName", res.getDisplayName());
                metaByKwId.put(cleanKwId, meta);
            }
        }
        // Always emit authoritative activeResourceIds & kwSourceIds (including empty arrays) so
        // KnowledgeWeaver never merges archived or deleted resources back from its local source map.
        payload.put("activeResourceIds", new ArrayList<>(activeResourceIds));
        payload.put("kwSourceIds", new ArrayList<>(kwSourceIds));
        if (!metaByKwId.isEmpty()) {
            payload.put("sourceMetadataByKwId", metaByKwId);
        }
        return activeResourceUuidSet;
    }
}
