package com.knowsphere.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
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

    @Test
    void rabbitMqOutboxTransportEnrichesSessionConversationHistoryChronologically() throws Exception {
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("amqp");
        props.setExchange("knowsphere.agent.exchange");
        props.setRoutingKey("kw.command.task.dispatch");

        UUID spaceId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        UUID currentTaskId = UUID.randomUUID();
        UUID priorTask1Id = UUID.randomUUID();
        UUID priorTask2Id = UUID.randomUUID();
        Instant t1 = Instant.parse("2026-12-04T05:00:00Z");
        Instant t2 = Instant.parse("2026-12-04T05:05:00Z");
        Instant t3 = Instant.parse("2026-12-04T05:10:00Z");

        com.knowsphere.task.TaskEntity currentTask = mock(com.knowsphere.task.TaskEntity.class);
        when(currentTask.getId()).thenReturn(currentTaskId);
        when(currentTask.getSpaceId()).thenReturn(spaceId);
        when(currentTask.getSessionId()).thenReturn(sessionId);
        when(currentTask.getInputQuestion()).thenReturn("展开讲讲拥塞窗口");
        when(currentTask.getKnowledgeBaseIdsJson()).thenReturn("[\"19cf0017-0df6-47a6-ad31-4769a691cf03\"]");
        when(currentTask.getCreatedAt()).thenReturn(t3);

        com.knowsphere.task.TaskEntity prior1 = mock(com.knowsphere.task.TaskEntity.class);
        when(prior1.getId()).thenReturn(priorTask1Id);
        when(prior1.getInputQuestion()).thenReturn("这份计网笔记主要讲了什么？");
        com.knowsphere.task.TaskEntity prior2 = mock(com.knowsphere.task.TaskEntity.class);
        when(prior2.getId()).thenReturn(priorTask2Id);
        when(prior2.getInputQuestion()).thenReturn("有哪些必考计算题？");

        com.knowsphere.task.TaskResultEntity res1 = mock(com.knowsphere.task.TaskResultEntity.class);
        when(res1.getSummary()).thenReturn("包含计算机网络各层概念与协议。");
        com.knowsphere.task.TaskResultEntity res2 = mock(com.knowsphere.task.TaskResultEntity.class);
        when(res2.getSummary()).thenReturn("重点考链路状态算法、拥塞窗口和子网划分。");

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        com.knowsphere.task.TaskResultRepository resultRepo = mock(com.knowsphere.task.TaskResultRepository.class);
        when(taskRepo.findById(currentTaskId)).thenReturn(java.util.Optional.of(currentTask));
        // Repository returns DESC order (most recent first); transport must reverse to chronological
        when(taskRepo.findRecentSessionTasksByStatus(
                eq(spaceId),
                eq(sessionId),
                eq(com.knowsphere.task.TaskStatus.SUCCEEDED),
                eq(currentTaskId),
                eq(t3),
                any()
        )).thenReturn(java.util.List.of(prior2, prior1));
        when(resultRepo.findByTaskId(priorTask1Id)).thenReturn(java.util.Optional.of(res1));
        when(resultRepo.findByTaskId(priorTask2Id)).thenReturn(java.util.Optional.of(res2));

        RabbitTemplate template = mock(RabbitTemplate.class);
        org.mockito.ArgumentCaptor<Message> messageCaptor = org.mockito.ArgumentCaptor.forClass(Message.class);
        org.mockito.Mockito.doAnswer(inv -> {
            CorrelationData cd = inv.getArgument(3);
            cd.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(eq("knowsphere.agent.exchange"), eq("kw.command.task.dispatch"), messageCaptor.capture(), any(CorrelationData.class));

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(props, template, objectMapper, taskRepo, resultRepo);
        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1",
                "CONFIRMED_BOTH",
                "outbox:mt-test",
                UUID.randomUUID(),
                currentTaskId,
                spaceId,
                "PLATFORM_TASK_SUBMITTED",
                "trace-mt",
                UUID.randomUUID(),
                "/api/v1/tasks/" + currentTaskId,
                "{}",
                t3
        );

        PublishResult result = transport.publish(env);
        assertEquals(PublishResult.Outcome.ACK, result.outcome());
        var wire = objectMapper.readTree(messageCaptor.getValue().getBody());
        var opaque = objectMapper.readTree(wire.path("opaquePayloadJson").asText());
        assertEquals(sessionId.toString(), opaque.path("sessionId").asText());
        var history = opaque.path("conversationHistory");
        assertEquals(4, history.size());
        assertEquals("user", history.get(0).path("role").asText());
        assertEquals("这份计网笔记主要讲了什么？", history.get(0).path("content").asText());
        assertEquals("assistant", history.get(1).path("role").asText());
        assertEquals("user", history.get(2).path("role").asText());
        assertEquals("有哪些必考计算题？", history.get(2).path("content").asText());
        assertEquals("assistant", history.get(3).path("role").asText());
    }

    @Test
    void outboxTransportCompactsEvictedOlderTurnsIntoRollingSessionSummary() throws Exception {
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("amqp");
        props.setExchange("knowsphere.agent.exchange");
        props.setRoutingKey("kw.command.task.dispatch");

        UUID spaceId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        UUID currentTaskId = UUID.randomUUID();
        Instant base = Instant.parse("2026-12-04T09:00:00Z");

        com.knowsphere.task.TaskEntity currentTask = mock(com.knowsphere.task.TaskEntity.class);
        when(currentTask.getId()).thenReturn(currentTaskId);
        when(currentTask.getSpaceId()).thenReturn(spaceId);
        when(currentTask.getSessionId()).thenReturn(sessionId);
        when(currentTask.getInputQuestion()).thenReturn("总结前面讨论的要点");
        when(currentTask.getKnowledgeBaseIdsJson()).thenReturn("[\"kb-1\"]");
        when(currentTask.getCreatedAt()).thenReturn(base.plusSeconds(600));

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        com.knowsphere.task.TaskResultRepository resultRepo = mock(com.knowsphere.task.TaskResultRepository.class);
        com.knowsphere.session.SessionRepository sessionRepo = mock(com.knowsphere.session.SessionRepository.class);
        com.knowsphere.session.SessionEntity session = new com.knowsphere.session.SessionEntity(
                sessionId, spaceId, UUID.randomUUID(), "Long Session",
                com.knowsphere.session.SessionStatus.ACTIVE, base, base
        );
        when(sessionRepo.findById(sessionId)).thenReturn(java.util.Optional.of(session));
        when(taskRepo.findById(currentTaskId)).thenReturn(java.util.Optional.of(currentTask));

        // 6 prior turns (oldest=turn1 .. newest=turn6); repo returns DESC order
        java.util.List<com.knowsphere.task.TaskEntity> descTasks = new java.util.ArrayList<>();
        for (int i = 6; i >= 1; i--) {
            UUID tid = UUID.randomUUID();
            com.knowsphere.task.TaskEntity pt = mock(com.knowsphere.task.TaskEntity.class);
            when(pt.getId()).thenReturn(tid);
            when(pt.getCreatedAt()).thenReturn(base.plusSeconds(i * 60L));
            when(pt.getInputQuestion()).thenReturn("第" + i + "轮问题");
            com.knowsphere.task.TaskResultEntity res = mock(com.knowsphere.task.TaskResultEntity.class);
            when(res.getSummary()).thenReturn("第" + i + "轮结论");
            when(resultRepo.findByTaskId(tid)).thenReturn(java.util.Optional.of(res));
            descTasks.add(pt);
        }
        when(taskRepo.findRecentSessionTasksByStatus(
                eq(spaceId), eq(sessionId), eq(com.knowsphere.task.TaskStatus.SUCCEEDED),
                eq(currentTaskId), eq(base.plusSeconds(600)), any()
        )).thenReturn(descTasks);

        RabbitTemplate template = mock(RabbitTemplate.class);
        org.mockito.ArgumentCaptor<Message> messageCaptor = org.mockito.ArgumentCaptor.forClass(Message.class);
        org.mockito.Mockito.doAnswer(inv -> {
            CorrelationData cd = inv.getArgument(3);
            cd.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(eq("knowsphere.agent.exchange"), eq("kw.command.task.dispatch"), messageCaptor.capture(), any(CorrelationData.class));

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(props, template, objectMapper, taskRepo, resultRepo, sessionRepo);
        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1", "CONFIRMED_BOTH", "outbox:rolling-1",
                UUID.randomUUID(), currentTaskId, spaceId, "PLATFORM_TASK_SUBMITTED",
                "trace-roll", UUID.randomUUID(), "/api/v1/tasks/" + currentTaskId, "{}", base.plusSeconds(600)
        );

        PublishResult pub = transport.publish(env);
        assertEquals(PublishResult.Outcome.ACK, pub.outcome());
        var wire = objectMapper.readTree(messageCaptor.getValue().getBody());
        var opaque = objectMapper.readTree(wire.path("opaquePayloadJson").asText());

        // Recent verbatim window keeps only the latest 4 turns (8 messages: turns 3..6)
        var history = opaque.path("conversationHistory");
        assertEquals(8, history.size());
        assertEquals("第3轮问题", history.get(0).path("content").asText());
        assertEquals("第6轮结论", history.get(7).path("content").asText());

        // Older 2 turns (turns 1..2) are evicted into rolling summary + turnsToCompress
        var summary = opaque.path("conversationSummary").asText();
        assertTrue(summary.contains("第1轮问题"));
        assertTrue(summary.contains("第2轮问题"));
        assertEquals(4, opaque.path("turnsToCompress").size());
        assertEquals(base.plusSeconds(120L).toString(), opaque.path("summaryCoveredUntil").asText());
        assertEquals(2, opaque.path("summaryCoveredTurns").asInt());

        // Session entity persisted deterministic fallback summary immediately
        assertTrue(session.getContextSummary().contains("第1轮问题"));
        assertEquals(base.plusSeconds(120L), session.getSummaryCoveredUntil());
        assertEquals(2, session.getSummaryCoveredTurns());
    }

    @Test
    void outboxTransportRoutesResourceDeletedToResourceSyncKey() {
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("amqp");
        props.setExchange("knowsphere.agent.exchange");
        props.setRoutingKey("kw.command.task.dispatch");

        RabbitTemplate template = mock(RabbitTemplate.class);
        org.mockito.Mockito.doAnswer(inv -> {
            CorrelationData cd = inv.getArgument(3);
            cd.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(eq("knowsphere.agent.exchange"), eq("kw.command.resource.sync"), any(Message.class), any(CorrelationData.class));

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(props, template, objectMapper, taskRepo);
        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1", "CONFIRMED_BOTH", "outbox:res-del-1",
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "RESOURCE_DELETED",
                "trace-del", UUID.randomUUID(), "", "{\"resourceId\":\"r1\"}", Instant.now()
        );

        PublishResult res = transport.publish(env);
        assertEquals(PublishResult.Outcome.ACK, res.outcome());
        verify(template).send(eq("knowsphere.agent.exchange"), eq("kw.command.resource.sync"), any(Message.class), any(CorrelationData.class));
    }
}
