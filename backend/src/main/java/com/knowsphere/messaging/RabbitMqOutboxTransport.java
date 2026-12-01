package com.knowsphere.messaging;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.task.TaskRepository;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;

/**
 * RabbitMQ implementation of {@link OutboxTransportPort} using publisher confirms.
 */
public class RabbitMqOutboxTransport implements OutboxTransportPort {

    private final KnowSphereMessagingProperties props;
    private final RabbitTemplate rabbitTemplate;
    private final ObjectMapper objectMapper;
    private final TaskRepository taskRepository;

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper
    ) {
        this(props, rabbitTemplate, objectMapper, null);
    }

    public RabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            TaskRepository taskRepository
    ) {
        this.props = props;
        this.rabbitTemplate = rabbitTemplate;
        this.objectMapper = objectMapper;
        this.taskRepository = taskRepository;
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
        if ("RESOURCE_UPLOADED".equals(envelope.logicalType())
                && configured != null
                && configured.startsWith("kw.command.")) {
            return "kw.command.resource.sync";
        }
        return configured;
    }

    private PlatformMessageEnvelope enrichForWire(PlatformMessageEnvelope envelope) {
        if (taskRepository == null
                || envelope.taskId() == null
                || "RESOURCE_UPLOADED".equals(envelope.logicalType())) {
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
}
