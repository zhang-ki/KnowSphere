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
        when(res1.getTaskId()).thenReturn(priorTask1Id);
        when(res2.getTaskId()).thenReturn(priorTask2Id);
        when(resultRepo.findByTaskIdIn(any())).thenReturn(java.util.List.of(res2, res1));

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
        verify(resultRepo).findByTaskIdIn(java.util.List.of(priorTask1Id, priorTask2Id));
        verify(resultRepo, org.mockito.Mockito.never()).findByTaskId(any());
        assertEquals(4, history.size());
        assertEquals("user", history.get(0).path("role").asText());
        assertEquals("这份计网笔记主要讲了什么？", history.get(0).path("content").asText());
        assertEquals("assistant", history.get(1).path("role").asText());
        assertEquals(res1.getSummary(), history.get(1).path("content").asText());
        assertEquals("user", history.get(2).path("role").asText());
        assertEquals("有哪些必考计算题？", history.get(2).path("content").asText());
        assertEquals("assistant", history.get(3).path("role").asText());
        assertEquals(res2.getSummary(), history.get(3).path("content").asText());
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
        var results = new java.util.ArrayList<com.knowsphere.task.TaskResultEntity>();
        when(resultRepo.findByTaskIdIn(any())).thenReturn(results);
        for (int i = 6; i >= 1; i--) {
            UUID tid = UUID.randomUUID();
            com.knowsphere.task.TaskEntity pt = mock(com.knowsphere.task.TaskEntity.class);
            when(pt.getId()).thenReturn(tid);
            when(pt.getCreatedAt()).thenReturn(base.plusSeconds(i * 60L));
            when(pt.getInputQuestion()).thenReturn("第" + i + "轮问题");
            com.knowsphere.task.TaskResultEntity res = mock(com.knowsphere.task.TaskResultEntity.class);
            when(res.getSummary()).thenReturn("第" + i + "轮结论");
            when(res.getTaskId()).thenReturn(tid);
            results.add(res);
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

    @Test
    void outboxTransportRoutesGitSyncAndRefreshToResourceSyncKeyAndEnrichesMappedKwSourcesOnTasks() throws Exception {
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("amqp");
        props.setExchange("knowsphere.agent.exchange");
        props.setRoutingKey("kw.command.task.dispatch");

        RabbitTemplate template = mock(RabbitTemplate.class);
        org.mockito.ArgumentCaptor<Message> messageCaptor = org.mockito.ArgumentCaptor.forClass(Message.class);
        org.mockito.ArgumentCaptor<String> routingKeyCaptor = org.mockito.ArgumentCaptor.forClass(String.class);
        org.mockito.Mockito.doAnswer(inv -> {
            CorrelationData cd = inv.getArgument(3);
            cd.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(eq("knowsphere.agent.exchange"), routingKeyCaptor.capture(), messageCaptor.capture(), any(CorrelationData.class));

        UUID spaceId = UUID.randomUUID();
        UUID kbId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        String kwSourceId = "kw-src-" + UUID.randomUUID();

        com.knowsphere.task.TaskEntity task = mock(com.knowsphere.task.TaskEntity.class);
        when(task.getId()).thenReturn(taskId);
        when(task.getSpaceId()).thenReturn(spaceId);
        when(task.getInputQuestion()).thenReturn("比较最近两个版本的变化");
        when(task.getKnowledgeBaseIdsJson()).thenReturn("[\"" + kbId + "\"]");

        com.knowsphere.resource.ResourceEntity mappedGitRes = mock(com.knowsphere.resource.ResourceEntity.class);
        when(mappedGitRes.getId()).thenReturn(resId);
        when(mappedGitRes.getKnowledgeBaseId()).thenReturn(kbId);
        when(mappedGitRes.getDisplayName()).thenReturn("demo-repo");
        when(mappedGitRes.getExternalSourceId()).thenReturn(kwSourceId);

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        when(taskRepo.findById(taskId)).thenReturn(java.util.Optional.of(task));
        com.knowsphere.resource.ResourceRepository resRepo = mock(com.knowsphere.resource.ResourceRepository.class);
        when(resRepo.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                eq(spaceId),
                eq(java.util.List.of(kbId)),
                eq(java.util.List.of(com.knowsphere.resource.ResourceStatus.DELETED, com.knowsphere.resource.ResourceStatus.ARCHIVED))
        )).thenReturn(java.util.List.of(mappedGitRes));

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(
                props, template, objectMapper, taskRepo, null, null, null, resRepo
        );

        // 1. GIT_REPOSITORY_SYNC and GIT_REPOSITORY_REFRESH route to kw.command.resource.sync
        for (String logicalType : java.util.List.of("GIT_REPOSITORY_SYNC", "GIT_REPOSITORY_REFRESH")) {
            PlatformMessageEnvelope gitEnv = new PlatformMessageEnvelope(
                    "ks-platform-msg-v1", "CONFIRMED_BOTH", "outbox:" + logicalType,
                    UUID.randomUUID(), resId, spaceId, logicalType,
                    "trace-git", UUID.randomUUID(), "", "{\"resourceId\":\"" + resId + "\"}", Instant.now()
            );
            assertEquals(PublishResult.Outcome.ACK, transport.publish(gitEnv).outcome());
        }

        // 2. Task dispatch enriches kwSourceIds & sourceMetadataByKwId alongside knowledgeBaseIdsJson
        PlatformMessageEnvelope taskEnv = new PlatformMessageEnvelope(
                "ks-platform-msg-v1", "CONFIRMED_BOTH", "outbox:task-kw-map",
                UUID.randomUUID(), taskId, spaceId, "PLATFORM_TASK_SUBMITTED",
                "trace-task", UUID.randomUUID(), "task:" + taskId, "{}", Instant.now()
        );
        assertEquals(PublishResult.Outcome.ACK, transport.publish(taskEnv).outcome());

        assertEquals(java.util.List.of("kw.command.resource.sync", "kw.command.resource.sync", "kw.command.task.dispatch"),
                routingKeyCaptor.getAllValues());
        var wire = objectMapper.readTree(messageCaptor.getAllValues().get(2).getBody());
        var opaque = objectMapper.readTree(wire.path("opaquePayloadJson").asText());
        assertEquals(1, opaque.path("kwSourceIds").size());
        assertEquals(kwSourceId, opaque.path("kwSourceIds").get(0).asText());
        assertEquals(resId.toString(), opaque.path("sourceMetadataByKwId").path(kwSourceId).path("resourceId").asText());
        assertEquals(kbId.toString(), opaque.path("sourceMetadataByKwId").path(kwSourceId).path("knowledgeBaseId").asText());
    }

    @Test
    void inboundAgentMessageDeserializes13ToolTraceHistoricalCitationsAndResourceSyncEvents() throws Exception {
        String completedJson = """
                {
                  "messageId": "kw-evt:123:completed",
                  "taskId": "11111111-1111-4111-8111-111111111111",
                  "kind": "COMPLETED",
                  "traceId": "trc-13tools",
                  "resultDraft": {
                    "id": "22222222-2222-4222-8222-222222222222",
                    "resultType": "ANSWER_SUMMARY",
                    "title": "KnowledgeWeaver Investigation",
                    "summary": "verify_token added strict: bool parameter in v2.",
                    "statusDetail": "ANSWERED",
                    "unansweredItems": [],
                    "references": [
                      {
                        "id": "33333333-3333-4333-8333-333333333333",
                        "referenceType": "EVIDENCE_SUMMARY",
                        "knowledgeBaseId": "44444444-4444-4444-8444-444444444444",
                        "resourceId": "55555555-5555-4555-8555-555555555555",
                        "resourceVersionId": null,
                        "displayLabel": "demo-repo",
                        "excerptSummary": "def verify_token(token: str) -> bool:",
                        "locatorHint": "app/auth.py#L10-L15@abc1234",
                        "opaqueRef": "kw:evidence:gen1:ev1",
                        "authorizationRequired": true,
                        "isHistorical": true,
                        "sourceRevisionId": "rev-v1",
                        "commitSha": "abc1234567890abcdef1234567890abcdef12345"
                      }
                    ],
                    "toolTraces": [
                      {
                        "step": 1,
                        "turn": 1,
                        "toolName": "list_source_revisions",
                        "arguments": {"source_id": "src-1"},
                        "hitCount": 2,
                        "offeredEvidenceIds": [],
                        "newEvidenceCount": 0,
                        "elapsedMs": 42,
                        "errorCode": null,
                        "stopReason": null
                      },
                      {
                        "step": 2,
                        "turn": 2,
                        "toolName": "diff_versions",
                        "arguments": {"source_id": "src-1", "detail_level": "full"},
                        "hitCount": 4,
                        "offeredEvidenceIds": ["ev1", "ev2"],
                        "newEvidenceCount": 2,
                        "elapsedMs": 180,
                        "errorCode": null,
                        "stopReason": null
                      }
                    ],
                    "storageRef": null,
                    "executionMode": "KNOWLEDGEWEAVER",
                    "isMockResult": false,
                    "agentContractVersion": "kw-external-v1",
                    "createdAt": "2026-12-08T03:00:00Z"
                  },
                  "errorCode": null,
                  "errorMessage": null,
                  "retryable": false,
                  "occurredAt": "2026-12-08T03:00:00Z"
                }
                """;
        InboundAgentMessage completed = objectMapper.readValue(completedJson, InboundAgentMessage.class);
        assertEquals(InboundAgentMessage.Kind.COMPLETED, completed.kind());
        assertEquals(2, completed.resultDraft().toolTraces().size());
        assertEquals("diff_versions", completed.resultDraft().toolTraces().get(1).toolName());
        assertTrue(Boolean.TRUE.equals(completed.resultDraft().references().get(0).isHistorical()));
        assertEquals("rev-v1", completed.resultDraft().references().get(0).sourceRevisionId());
        assertEquals("abc1234567890abcdef1234567890abcdef12345", completed.resultDraft().references().get(0).commitSha());

        String syncJson = """
                {
                  "messageId": "kw-evt:sync-1:resource_synced",
                  "taskId": null,
                  "kind": "RESOURCE_SYNCED",
                  "traceId": "trc-sync",
                  "resourceId": "55555555-5555-4555-8555-555555555555",
                  "spaceId": "66666666-6666-4666-8666-666666666666",
                  "kwSourceId": "77777777-7777-4777-8777-777777777777",
                  "commitSha": "def987654321",
                  "revisionId": "rev-v2",
                  "errorCode": null,
                  "errorMessage": null,
                  "retryable": false,
                  "occurredAt": "2026-12-08T03:05:00Z"
                }
                """;
        InboundAgentMessage syncEvt = objectMapper.readValue(syncJson, InboundAgentMessage.class);
        assertEquals(InboundAgentMessage.Kind.RESOURCE_SYNCED, syncEvt.kind());
        assertEquals(UUID.fromString("55555555-5555-4555-8555-555555555555"), syncEvt.resourceId());
        assertEquals("77777777-7777-4777-8777-777777777777", syncEvt.kwSourceId());
        assertEquals("def987654321", syncEvt.commitSha());
    }

    @Test
    void rabbitMqOutboxTransportAlwaysEmitsAuthoritativeActiveResourceAndKwSourceScope() throws Exception {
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

        UUID spaceId = UUID.randomUUID();
        UUID kbId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        UUID activeResId = UUID.randomUUID();

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        com.knowsphere.task.TaskEntity taskEntity = mock(com.knowsphere.task.TaskEntity.class);
        when(taskEntity.getId()).thenReturn(taskId);
        when(taskEntity.getSpaceId()).thenReturn(spaceId);
        when(taskEntity.getSessionId()).thenReturn(null);
        when(taskEntity.getKnowledgeBaseIdsJson()).thenReturn("[\"" + kbId + "\"]");
        when(taskRepo.findById(taskId)).thenReturn(java.util.Optional.of(taskEntity));

        com.knowsphere.resource.ResourceRepository resourceRepo = mock(com.knowsphere.resource.ResourceRepository.class);
        // Case 1: all resources in KB are archived -> repository returns empty active list
        when(resourceRepo.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                eq(spaceId),
                eq(java.util.List.of(kbId)),
                eq(java.util.List.of(com.knowsphere.resource.ResourceStatus.DELETED, com.knowsphere.resource.ResourceStatus.ARCHIVED))
        )).thenReturn(java.util.List.of());

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(
                props, template, objectMapper, taskRepo, null, null, null, resourceRepo
        );

        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1",
                PlatformMessageEnvelope.CONTRACT_STATUS,
                "outbox:archive-empty",
                UUID.randomUUID(),
                taskId,
                spaceId,
                "PLATFORM_TASK_SUBMITTED",
                "trace-arch-1",
                UUID.randomUUID(),
                "task:" + taskId,
                "{\"question\":\"archived check\",\"knowledgeBaseIdsJson\":\"[\\\"" + kbId + "\\\"]\"}",
                Instant.now()
        );
        assertEquals(PublishResult.Outcome.ACK, transport.publish(env).outcome());

        var emptyPayload = objectMapper.readTree(
                objectMapper.readTree(messageCaptor.getValue().getBody()).path("opaquePayloadJson").asText()
        );
        assertTrue(emptyPayload.has("activeResourceIds"));
        assertTrue(emptyPayload.path("activeResourceIds").isArray());
        assertEquals(0, emptyPayload.path("activeResourceIds").size());
        assertTrue(emptyPayload.has("kwSourceIds"));
        assertEquals(0, emptyPayload.path("kwSourceIds").size());

        // Case 2: active synced resource + bookmark (NOT_APPLICABLE) -> only active searchable resource emitted
        com.knowsphere.resource.ResourceEntity activeRes = mock(com.knowsphere.resource.ResourceEntity.class);
        when(activeRes.getId()).thenReturn(activeResId);
        when(activeRes.getKnowledgeBaseId()).thenReturn(kbId);
        when(activeRes.getDisplayName()).thenReturn("Active Doc.pdf");
        when(activeRes.getExternalSourceId()).thenReturn("kw-src-1");
        when(activeRes.getAgentSyncStatus()).thenReturn(com.knowsphere.resource.AgentSyncStatus.SYNCED);

        com.knowsphere.resource.ResourceEntity bookmarkRes = mock(com.knowsphere.resource.ResourceEntity.class);
        when(bookmarkRes.getAgentSyncStatus()).thenReturn(com.knowsphere.resource.AgentSyncStatus.NOT_APPLICABLE);

        when(resourceRepo.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                eq(spaceId),
                eq(java.util.List.of(kbId)),
                eq(java.util.List.of(com.knowsphere.resource.ResourceStatus.DELETED, com.knowsphere.resource.ResourceStatus.ARCHIVED))
        )).thenReturn(java.util.List.of(activeRes, bookmarkRes));

        assertEquals(PublishResult.Outcome.ACK, transport.publish(env).outcome());
        var activePayload = objectMapper.readTree(
                objectMapper.readTree(messageCaptor.getValue().getBody()).path("opaquePayloadJson").asText()
        );
        assertEquals(1, activePayload.path("activeResourceIds").size());
        assertEquals(activeResId.toString(), activePayload.path("activeResourceIds").get(0).asText());
        assertEquals(1, activePayload.path("kwSourceIds").size());
        assertEquals("kw-src-1", activePayload.path("kwSourceIds").get(0).asText());
    }

    @Test
    void rabbitMqOutboxTransportFailsClosedOnScopeLookupErrorAndRetriesWithFreshActiveResources() throws Exception {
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

        UUID spaceId = UUID.randomUUID();
        UUID kbId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        UUID keptResId = UUID.randomUUID();

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        com.knowsphere.task.TaskEntity taskEntity = mock(com.knowsphere.task.TaskEntity.class);
        when(taskEntity.getId()).thenReturn(taskId);
        when(taskEntity.getSpaceId()).thenReturn(spaceId);
        when(taskEntity.getSessionId()).thenReturn(null);
        when(taskEntity.getKnowledgeBaseIdsJson()).thenReturn("[\"" + kbId + "\"]");
        when(taskRepo.findById(taskId)).thenReturn(java.util.Optional.of(taskEntity));

        com.knowsphere.resource.ResourceRepository resourceRepo = mock(com.knowsphere.resource.ResourceRepository.class);
        when(resourceRepo.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                eq(spaceId),
                eq(java.util.List.of(kbId)),
                eq(java.util.List.of(com.knowsphere.resource.ResourceStatus.DELETED, com.knowsphere.resource.ResourceStatus.ARCHIVED))
        )).thenThrow(new RuntimeException("Simulated transient DB outage"));

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(
                props, template, objectMapper, taskRepo, null, null, null, resourceRepo
        );

        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1",
                PlatformMessageEnvelope.CONTRACT_STATUS,
                "outbox:scope-retry",
                UUID.randomUUID(),
                taskId,
                spaceId,
                "PLATFORM_TASK_SUBMITTED",
                "trace-scope-retry",
                UUID.randomUUID(),
                "task:" + taskId,
                "{\"requireActiveResourceScope\":true,\"question\":\"retry check\"}",
                Instant.now()
        );

        // Attempt 1: DB outage during active scope lookup -> NACK (retryable), broker NEVER receives message
        PublishResult failedAttempt = transport.publish(env);
        assertEquals(PublishResult.Outcome.NACK, failedAttempt.outcome());
        assertTrue(failedAttempt.detail().contains("SCOPE_RESOLUTION_FAILED"));
        org.mockito.Mockito.verify(template, org.mockito.Mockito.never()).send(any(), any(), any(), any());

        // Attempt 2: DB recovers with only keptResId still active -> publishes with fresh activeResourceIds
        com.knowsphere.resource.ResourceEntity keptRes = mock(com.knowsphere.resource.ResourceEntity.class);
        when(keptRes.getId()).thenReturn(keptResId);
        when(keptRes.getKnowledgeBaseId()).thenReturn(kbId);
        when(keptRes.getDisplayName()).thenReturn("Kept Doc.md");
        when(keptRes.getExternalSourceId()).thenReturn("kw-src-kept");
        when(keptRes.getAgentSyncStatus()).thenReturn(com.knowsphere.resource.AgentSyncStatus.SYNCED);

        org.mockito.Mockito.reset(resourceRepo);
        when(resourceRepo.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                eq(spaceId),
                eq(java.util.List.of(kbId)),
                eq(java.util.List.of(com.knowsphere.resource.ResourceStatus.DELETED, com.knowsphere.resource.ResourceStatus.ARCHIVED))
        )).thenReturn(java.util.List.of(keptRes));

        PublishResult retryAttempt = transport.publish(env);
        assertEquals(PublishResult.Outcome.ACK, retryAttempt.outcome());
        org.mockito.Mockito.verify(template, org.mockito.Mockito.times(1))
                .send(eq("knowsphere.agent.exchange"), eq("kw.command.task.dispatch"), any(Message.class), any(CorrelationData.class));
        var wirePayload = objectMapper.readTree(
                objectMapper.readTree(messageCaptor.getValue().getBody()).path("opaquePayloadJson").asText()
        );
        assertEquals(1, wirePayload.path("activeResourceIds").size());
        assertEquals(keptResId.toString(), wirePayload.path("activeResourceIds").get(0).asText());
        assertEquals("kw-src-kept", wirePayload.path("kwSourceIds").get(0).asText());
    }

    @Test
    void rabbitMqOutboxTransportFlagsScopeChangedWhenSessionSwitchesKnowledgeBases() throws Exception {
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

        UUID spaceId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        UUID kbA = UUID.randomUUID();
        UUID kbB = UUID.randomUUID();
        UUID priorTaskId = UUID.randomUUID();
        UUID currentTaskId = UUID.randomUUID();

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        com.knowsphere.task.TaskResultRepository resultRepo = mock(com.knowsphere.task.TaskResultRepository.class);
        com.knowsphere.resource.ResourceRepository resourceRepo = mock(com.knowsphere.resource.ResourceRepository.class);

        com.knowsphere.task.TaskEntity priorTask = mock(com.knowsphere.task.TaskEntity.class);
        when(priorTask.getId()).thenReturn(priorTaskId);
        when(priorTask.getCreatedAt()).thenReturn(Instant.parse("2026-12-10T00:00:00Z"));
        when(priorTask.getInputQuestion()).thenReturn("A 库里的端口是多少？");
        when(priorTask.getKnowledgeBaseIdsJson()).thenReturn("[\"" + kbA + "\"]");

        com.knowsphere.task.TaskResultEntity priorResult = mock(com.knowsphere.task.TaskResultEntity.class);
        when(priorResult.getStatusDetail()).thenReturn(com.knowsphere.task.ResultStatusDetail.ANSWERED);
        when(priorResult.getSummary()).thenReturn("A 库里记录的端口是 9443。");
        when(priorResult.getTaskId()).thenReturn(priorTaskId);
        when(resultRepo.findByTaskIdIn(any())).thenReturn(java.util.List.of(priorResult));

        com.knowsphere.task.TaskEntity currentTask = mock(com.knowsphere.task.TaskEntity.class);
        when(currentTask.getId()).thenReturn(currentTaskId);
        when(currentTask.getSpaceId()).thenReturn(spaceId);
        when(currentTask.getSessionId()).thenReturn(sessionId);
        when(currentTask.getCreatedAt()).thenReturn(Instant.parse("2026-12-10T00:01:00Z"));
        when(currentTask.getInputQuestion()).thenReturn("第一轮说的那个端口在这里怎么配置的？");
        when(currentTask.getKnowledgeBaseIdsJson()).thenReturn("[\"" + kbB + "\"]");
        when(taskRepo.findById(currentTaskId)).thenReturn(java.util.Optional.of(currentTask));
        when(taskRepo.findRecentSessionTasksByStatus(
                eq(spaceId), eq(sessionId), eq(com.knowsphere.task.TaskStatus.SUCCEEDED),
                eq(currentTaskId), any(), any()
        )).thenReturn(java.util.List.of(priorTask));

        when(resourceRepo.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                eq(spaceId), eq(java.util.List.of(kbB)), any()
        )).thenReturn(java.util.List.of());

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(
                props, template, objectMapper, taskRepo, resultRepo, null, null, resourceRepo
        );
        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1",
                PlatformMessageEnvelope.CONTRACT_STATUS,
                "outbox:kb-switch",
                UUID.randomUUID(),
                currentTaskId,
                spaceId,
                "PLATFORM_TASK_SUBMITTED",
                "trace-kb-switch",
                UUID.randomUUID(),
                "task:" + currentTaskId,
                "{\"requireActiveResourceScope\":true}",
                Instant.now()
        );
        assertEquals(PublishResult.Outcome.ACK, transport.publish(env).outcome());
        var wirePayload = objectMapper.readTree(
                objectMapper.readTree(messageCaptor.getValue().getBody()).path("opaquePayloadJson").asText()
        );
        assertTrue(wirePayload.path("scopeChanged").asBoolean(false));
        assertEquals(2, wirePayload.path("conversationHistory").size());
    }

    @Test
    void rabbitMqOutboxTransportFlagsScopeChangedWhenPreviouslyCitedResourceIsArchivedInSameKb() throws Exception {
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

        UUID spaceId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        UUID kbId = UUID.randomUUID();
        UUID archivedPdfId = UUID.randomUUID();
        UUID remainingActiveId = UUID.randomUUID();
        UUID priorTaskId = UUID.randomUUID();
        UUID currentTaskId = UUID.randomUUID();

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        com.knowsphere.task.TaskResultRepository resultRepo = mock(com.knowsphere.task.TaskResultRepository.class);
        com.knowsphere.resource.ResourceRepository resourceRepo = mock(com.knowsphere.resource.ResourceRepository.class);
        com.knowsphere.task.ResultReferenceRepository refRepo = mock(com.knowsphere.task.ResultReferenceRepository.class);

        com.knowsphere.task.TaskEntity priorTask = mock(com.knowsphere.task.TaskEntity.class);
        when(priorTask.getId()).thenReturn(priorTaskId);
        when(priorTask.getCreatedAt()).thenReturn(Instant.parse("2026-12-10T00:00:00Z"));
        when(priorTask.getInputQuestion()).thenReturn("PDF 里的压力截止值是多少？");
        when(priorTask.getKnowledgeBaseIdsJson()).thenReturn("[\"" + kbId + "\"]");

        com.knowsphere.task.TaskResultEntity priorResult = mock(com.knowsphere.task.TaskResultEntity.class);
        when(priorResult.getStatusDetail()).thenReturn(com.knowsphere.task.ResultStatusDetail.ANSWERED);
        when(priorResult.getSummary()).thenReturn("压力截止值为 47 kPa（第 2 页）。");
        when(priorResult.getTaskId()).thenReturn(priorTaskId);
        when(resultRepo.findByTaskIdIn(any())).thenReturn(java.util.List.of(priorResult));

        com.knowsphere.task.ResultReferenceEntity priorPdfRef = mock(com.knowsphere.task.ResultReferenceEntity.class);
        when(priorPdfRef.getResourceId()).thenReturn(archivedPdfId);
        when(refRepo.findByTaskIdInOrderByTaskIdAscOrdinalAsc(eq(java.util.List.of(priorTaskId))))
                .thenReturn(java.util.List.of(priorPdfRef));

        com.knowsphere.task.TaskEntity currentTask = mock(com.knowsphere.task.TaskEntity.class);
        when(currentTask.getId()).thenReturn(currentTaskId);
        when(currentTask.getSpaceId()).thenReturn(spaceId);
        when(currentTask.getSessionId()).thenReturn(sessionId);
        when(currentTask.getCreatedAt()).thenReturn(Instant.parse("2026-12-10T00:01:00Z"));
        when(currentTask.getInputQuestion()).thenReturn("第一轮说的压力截止值是多少？");
        when(currentTask.getKnowledgeBaseIdsJson()).thenReturn("[\"" + kbId + "\"]");
        when(taskRepo.findById(currentTaskId)).thenReturn(java.util.Optional.of(currentTask));
        when(taskRepo.findRecentSessionTasksByStatus(
                eq(spaceId), eq(sessionId), eq(com.knowsphere.task.TaskStatus.SUCCEEDED),
                eq(currentTaskId), any(), any()
        )).thenReturn(java.util.List.of(priorTask));

        // Only remainingActiveId is active in kbId; archivedPdfId was archived
        com.knowsphere.resource.ResourceEntity remaining = mock(com.knowsphere.resource.ResourceEntity.class);
        when(remaining.getId()).thenReturn(remainingActiveId);
        when(remaining.getKnowledgeBaseId()).thenReturn(kbId);
        when(remaining.getDisplayName()).thenReturn("other.md");
        when(remaining.getExternalSourceId()).thenReturn("kw-src-other");
        when(remaining.getAgentSyncStatus()).thenReturn(com.knowsphere.resource.AgentSyncStatus.SYNCED);
        when(resourceRepo.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                eq(spaceId), eq(java.util.List.of(kbId)), any()
        )).thenReturn(java.util.List.of(remaining));

        RabbitMqOutboxTransport transport = new RabbitMqOutboxTransport(
                props, template, objectMapper, taskRepo, resultRepo, null, null, resourceRepo, refRepo
        );
        PlatformMessageEnvelope env = new PlatformMessageEnvelope(
                "ks-platform-msg-v1",
                PlatformMessageEnvelope.CONTRACT_STATUS,
                "outbox:same-kb-archived",
                UUID.randomUUID(),
                currentTaskId,
                spaceId,
                "PLATFORM_TASK_SUBMITTED",
                "trace-same-kb-archived",
                UUID.randomUUID(),
                "task:" + currentTaskId,
                "{\"requireActiveResourceScope\":true}",
                Instant.now()
        );
        assertEquals(PublishResult.Outcome.ACK, transport.publish(env).outcome());
        var wirePayload = objectMapper.readTree(
                objectMapper.readTree(messageCaptor.getValue().getBody()).path("opaquePayloadJson").asText()
        );
        assertTrue(wirePayload.path("scopeChanged").asBoolean(false));
        assertEquals(1, wirePayload.path("activeResourceIds").size());
        assertEquals(remainingActiveId.toString(), wirePayload.path("activeResourceIds").get(0).asText());
    }

    @Test
    void rabbitMqOutboxTransportStampsTaskOperationOnWirePayload() throws Exception {
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("amqp");
        props.setExchange("knowsphere.agent.exchange");
        props.setRoutingKey("kw.command.task.dispatch");

        UUID spaceId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        com.knowsphere.task.TaskEntity task = mock(com.knowsphere.task.TaskEntity.class);
        when(task.getId()).thenReturn(taskId);
        when(task.getSpaceId()).thenReturn(spaceId);
        when(task.getInputQuestion()).thenReturn("对比最近三个版本的变化");
        when(task.getOperation()).thenReturn(com.knowsphere.task.TaskOperation.INVESTIGATION);

        com.knowsphere.task.TaskRepository taskRepo = mock(com.knowsphere.task.TaskRepository.class);
        com.knowsphere.task.TaskResultRepository resultRepo = mock(com.knowsphere.task.TaskResultRepository.class);
        when(taskRepo.findById(taskId)).thenReturn(java.util.Optional.of(task));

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
                PlatformMessageEnvelope.CONTRACT_STATUS,
                "outbox:op-investigation",
                UUID.randomUUID(),
                taskId,
                spaceId,
                "PLATFORM_TASK_SUBMITTED",
                "trace-op-inv",
                UUID.randomUUID(),
                "/api/v1/tasks/" + taskId,
                "{}",
                Instant.now()
        );

        assertEquals(PublishResult.Outcome.ACK, transport.publish(env).outcome());
        var opaque = objectMapper.readTree(
                objectMapper.readTree(messageCaptor.getValue().getBody()).path("opaquePayloadJson").asText()
        );
        assertEquals("INVESTIGATION", opaque.path("operation").asText());
        assertEquals("对比最近三个版本的变化", opaque.path("question").asText());
    }
}
