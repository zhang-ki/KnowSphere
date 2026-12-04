package com.knowsphere.messaging;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.session.SessionEntity;
import com.knowsphere.session.SessionRepository;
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
import java.util.List;
import java.util.Map;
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

    private final KnowSphereMessagingProperties props;
    private final RabbitTemplate rabbitTemplate;
    private final ObjectMapper objectMapper;
    private final TaskRepository taskRepository;
    private final TaskResultRepository taskResultRepository;
    private final SessionRepository sessionRepository;
    private final SessionContextSummaryService sessionContextSummaryService;

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper
    ) {
        this(props, rabbitTemplate, objectMapper, null, null, null, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository
    ) {
        this(props, rabbitTemplate, objectMapper, taskRepository, null, null, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository
    ) {
        this(props, rabbitTemplate, objectMapper, taskRepository, taskResultRepository, null, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository,
            SessionRepository sessionRepository
    ) {
        this(props, rabbitTemplate, objectMapper, taskRepository, taskResultRepository, sessionRepository, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository,
            SessionRepository sessionRepository,
            SessionContextSummaryService sessionContextSummaryService
    ) {
        this.props = props;
        this.rabbitTemplate = rabbitTemplate;
        this.objectMapper = objectMapper;
        this.taskRepository = taskRepository;
        this.taskResultRepository = taskResultRepository;
        this.sessionRepository = sessionRepository;
        this.sessionContextSummaryService = sessionContextSummaryService;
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
        } catch (java.util.concurrent.TimeoutException ex) {
            return PublishResult.of(PublishResult.Outcome.TIMEOUT, ex.getMessage());
        } catch (Exception ex) {
            return PublishResult.of(PublishResult.Outcome.NACK, ex.getClass().getSimpleName() + ": " + ex.getMessage());
        }
    }

    private String resolveRoutingKey(PlatformMessageEnvelope envelope) {
        String configured = props.getRoutingKey();
        if (("RESOURCE_UPLOADED".equals(envelope.logicalType())
                || "RESOURCE_DELETED".equals(envelope.logicalType()))
                && configured != null
                && configured.startsWith("kw.command.")) {
            return "kw.command.resource.sync";
        }
        return configured;
    }

    private PlatformMessageEnvelope enrichForWire(PlatformMessageEnvelope envelope) {
        if (taskRepository == null
                || envelope.taskId() == null
                || "RESOURCE_UPLOADED".equals(envelope.logicalType())
                || "RESOURCE_DELETED".equals(envelope.logicalType())) {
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
        return taskRepository.findById(envelope.taskId())
                .map(task -> {
                    try {
                        Map<String, Object> payload = new LinkedHashMap<>();
                        if (envelope.opaquePayloadJson() != null && !envelope.opaquePayloadJson().isBlank()) {
                            payload.putAll(objectMapper.readValue(
                                    envelope.opaquePayloadJson(),
                                    new TypeReference<Map<String, Object>>() {}
                            ));
                        }
                        if (task.getInputQuestion() != null && !task.getInputQuestion().isBlank()) {
                            payload.put("question", task.getInputQuestion());
                        }
                        if (task.getKnowledgeBaseIdsJson() != null && !task.getKnowledgeBaseIdsJson().isBlank()) {
                            payload.put("knowledgeBaseIdsJson", task.getKnowledgeBaseIdsJson());
                        }
                        if (task.getSessionId() != null) {
                            payload.put("sessionId", task.getSessionId().toString());
                            SessionContextCompactor.ContextWindow window = loadSessionContextWindow(task);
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
                                objectMapper.writeValueAsString(payload),
                                envelope.createdAt()
                        );
                    } catch (Exception ignored) {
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
                })
                .orElseGet(() -> new PlatformMessageEnvelope(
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
                ));
    }

    private SessionContextCompactor.ContextWindow loadSessionContextWindow(TaskEntity currentTask) {
        if (taskRepository == null
                || taskResultRepository == null
                || currentTask.getSessionId() == null
                || currentTask.getSpaceId() == null
                || currentTask.getCreatedAt() == null) {
            return new SessionContextCompactor.ContextWindow("", "", List.of(), List.of(), null, 0);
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
            return new SessionContextCompactor.ContextWindow(
                    clean, clean, List.of(), List.of(), existingCoveredUntil, existingCoveredTurns);
        }
        List<TaskEntity> chronological = new ArrayList<>(recentDesc);
        Collections.reverse(chronological);
        List<SessionContextCompactor.PriorTurn> validTurns = new ArrayList<>();
        for (TaskEntity prior : chronological) {
            TaskResultEntity result = taskResultRepository.findByTaskId(prior.getId()).orElse(null);
            if (result != null && result.getStatusDetail() == ResultStatusDetail.INSUFFICIENT) {
                continue;
            }
            validTurns.add(new SessionContextCompactor.PriorTurn(
                    prior.getCreatedAt(),
                    prior.getInputQuestion(),
                    result != null ? result.getSummary() : ""
            ));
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
        return window;
    }
}
