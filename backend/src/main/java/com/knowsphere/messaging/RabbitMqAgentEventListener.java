package com.knowsphere.messaging;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;

/**
 * RabbitMQ listener consuming kw-external-v1 InboundAgentMessage events from KnowledgeWeaver.
 */
public class RabbitMqAgentEventListener {

    private static final int MAX_TRACKED_REDELIVERIES = 4096;

    private final AgentEventConsumer consumer;
    private final ObjectMapper objectMapper;
    private final ConcurrentHashMap<String, AtomicInteger> fallbackDeliveryCounts = new ConcurrentHashMap<>();

    public RabbitMqAgentEventListener(AgentEventConsumer consumer, ObjectMapper objectMapper) {
        this.consumer = consumer;
        this.objectMapper = objectMapper;
    }

    @RabbitListener(queues = "${knowsphere.messaging.inbound-queue:knowsphere.agent.events}")
    public void handle(Message message) {
        InboundAgentMessage parsed;
        try {
            parsed = objectMapper.readValue(message.getBody(), InboundAgentMessage.class);
        } catch (Exception ex) {
            throw new AmqpRejectAndDontRequeueException("Invalid InboundAgentMessage JSON", ex);
        }

        int deliveryCount = 1;
        String trackingKey = parsed.messageId() != null && !parsed.messageId().isBlank()
                ? parsed.messageId()
                : message.getMessageProperties().getMessageId();
        Object redelivered = message.getMessageProperties().getHeaders().get("x-delivery-count");
        if (redelivered instanceof Number n) {
            deliveryCount = Math.max(1, n.intValue());
        } else if (trackingKey != null && !trackingKey.isBlank()) {
            if (fallbackDeliveryCounts.size() >= MAX_TRACKED_REDELIVERIES && !fallbackDeliveryCounts.containsKey(trackingKey)) {
                fallbackDeliveryCounts.clear();
            }
            int seen = fallbackDeliveryCounts.computeIfAbsent(trackingKey, k -> new AtomicInteger(0)).incrementAndGet();
            deliveryCount = Boolean.TRUE.equals(message.getMessageProperties().isRedelivered())
                    ? Math.max(2, seen)
                    : seen;
        } else if (Boolean.TRUE.equals(message.getMessageProperties().isRedelivered())) {
            deliveryCount = 2;
        }

        InboundDisposition disposition = consumer.onMessage(parsed, deliveryCount);
        if (disposition != InboundDisposition.REQUEUED_TRANSIENT && trackingKey != null) {
            fallbackDeliveryCounts.remove(trackingKey);
        }
        if (disposition == InboundDisposition.DEAD_LETTERED) {
            throw new AmqpRejectAndDontRequeueException("Dead-lettered inbound agent message: " + parsed.messageId());
        }
        if (disposition == InboundDisposition.REQUEUED_TRANSIENT) {
            throw new IllegalStateException("Transient failure processing inbound agent message: " + parsed.messageId());
        }
    }
}
