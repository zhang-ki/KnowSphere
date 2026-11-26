package com.knowsphere.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.knowsphere.agent.KnowledgeWeaverAgentPort;
import com.knowsphere.task.ExecutionMode;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;

class RabbitMqAdapterTest {

    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    @Test
    void knowledgeWeaverAgentPortReportsRealContractMetadata() {
        OutboxRelayService relay = mock(OutboxRelayService.class);
        KnowledgeWeaverAgentPort port = new KnowledgeWeaverAgentPort(relay);

        assertEquals(ExecutionMode.KNOWLEDGEWEAVER, port.executionMode());
        assertFalse(port.isMockMode());
        assertEquals("kw-external-v1", port.agentContractVersion());

        port.onTaskQueued(UUID.randomUUID(), UUID.randomUUID());
        verify(relay).runOnce();
    }

    @Test
    void rabbitMqOutboxTransportPublishesWithConfirmAck() {
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("amqp");
        props.setExchange("knowsphere.agent.exchange");
        props.setRoutingKey("kw.command.task.dispatch");

        RabbitTemplate template = mock(RabbitTemplate.class);
        org.mockito.ArgumentCaptor<Message> messageCaptor = org.mockito.ArgumentCaptor.forClass(Message.class);
        org.mockito.Mockito.doAnswer(inv -> {
            CorrelationData cd = inv.getArgument(3);
            cd.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(eq("knowsphere.agent.exchange"), eq("kw.command.task.dispatch"), messageCaptor.capture(), any(CorrelationData.class));

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(props, template, objectMapper);
        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1",
                PlatformMessageEnvelope.CONTRACT_STATUS,
                "outbox:1",
                UUID.randomUUID(),
                UUID.randomUUID(),
                UUID.randomUUID(),
                "TASK_DISPATCHED",
                "trace-1",
                UUID.randomUUID(),
                "/api/v1/tasks/1",
                "{\"query\":\"hello\"}",
                Instant.now()
        );

        PublishResult result = transport.publish(env);
        assertEquals(PublishResult.Outcome.ACK, result.outcome());
        try {
            var wireJson = objectMapper.readTree(messageCaptor.getValue().getBody());
            assertEquals("CONFIRMED_BOTH", wireJson.path("contractStatus").asText());
        } catch (Exception ex) {
            throw new AssertionError("Failed to parse published RabbitMQ wire payload", ex);
        }
    }

    @Test
    void rabbitMqAgentEventListenerRoutesValidAndInvalidPayloads() throws Exception {
        AgentEventConsumer consumer = mock(AgentEventConsumer.class);
        RabbitMqAgentEventListener listener = new RabbitMqAgentEventListener(consumer, objectMapper);

        InboundAgentMessage msg = new InboundAgentMessage(
                "kw-evt:1:running",
                UUID.randomUUID(),
                InboundAgentMessage.Kind.RUNNING,
                "trace-1",
                null,
                null,
                null,
                false,
                Instant.now()
        );
        when(consumer.onMessage(any(), eq(1))).thenReturn(InboundDisposition.PROCESSED);
        listener.handle(new Message(objectMapper.writeValueAsBytes(msg), new MessageProperties()));
        verify(consumer).onMessage(any(), eq(1));

        Message bad = new Message("not-json".getBytes(StandardCharsets.UTF_8), new MessageProperties());
        assertThrows(AmqpRejectAndDontRequeueException.class, () -> listener.handle(bad));
    }

    @Test
    void rabbitMqOutboxTransportTreatsAckWithReturnedMessageAsUnroutable() {
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("amqp");
        props.setExchange("knowsphere.agent.exchange");
        props.setRoutingKey("kw.command.task.dispatch");

        RabbitTemplate template = mock(RabbitTemplate.class);
        org.mockito.Mockito.doAnswer(inv -> {
            CorrelationData cd = inv.getArgument(3);
            cd.setReturned(new org.springframework.amqp.core.ReturnedMessage(
                    new Message(new byte[0], new MessageProperties()),
                    312,
                    "NO_ROUTE",
                    "knowsphere.agent.exchange",
                    "kw.command.task.dispatch"
            ));
            cd.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(eq("knowsphere.agent.exchange"), eq("kw.command.task.dispatch"), any(Message.class), any(CorrelationData.class));

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(props, template, objectMapper);
        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1",
                "CONFIRMED_BOTH",
                "outbox:unroutable",
                UUID.randomUUID(),
                UUID.randomUUID(),
                UUID.randomUUID(),
                "TASK_DISPATCHED",
                "trace-u",
                UUID.randomUUID(),
                "/api/v1/tasks/u",
                "{\"query\":\"hello\"}",
                Instant.now()
        );

        PublishResult result = transport.publish(env);
        assertEquals(PublishResult.Outcome.UNROUTABLE, result.outcome());
    }

    @Test
    void rabbitMqAgentEventListenerTracksClassicQueueRedeliveriesWithoutHeader() throws Exception {
        AgentEventConsumer consumer = mock(AgentEventConsumer.class);
        RabbitMqAgentEventListener listener = new RabbitMqAgentEventListener(consumer, objectMapper);

        InboundAgentMessage msg = new InboundAgentMessage(
                "kw-evt:classic:running",
                UUID.randomUUID(),
                InboundAgentMessage.Kind.RUNNING,
                "trace-c",
                null,
                null,
                null,
                false,
                Instant.now()
        );
        when(consumer.onMessage(any(), eq(1))).thenReturn(InboundDisposition.REQUEUED_TRANSIENT);
        when(consumer.onMessage(any(), eq(2))).thenReturn(InboundDisposition.REQUEUED_TRANSIENT);
        when(consumer.onMessage(any(), eq(3))).thenReturn(InboundDisposition.DEAD_LETTERED);

        byte[] body = objectMapper.writeValueAsBytes(msg);
        MessageProperties p1 = new MessageProperties();
        assertThrows(IllegalStateException.class, () -> listener.handle(new Message(body, p1)));
        MessageProperties p2 = new MessageProperties();
        p2.setRedelivered(true);
        assertThrows(IllegalStateException.class, () -> listener.handle(new Message(body, p2)));
        MessageProperties p3 = new MessageProperties();
        p3.setRedelivered(true);
        assertThrows(AmqpRejectAndDontRequeueException.class, () -> listener.handle(new Message(body, p3)));

        verify(consumer).onMessage(any(), eq(1));
        verify(consumer).onMessage(any(), eq(2));
        verify(consumer).onMessage(any(), eq(3));
    }
}
