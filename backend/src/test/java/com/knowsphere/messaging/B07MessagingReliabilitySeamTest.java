package com.knowsphere.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.inbox.InboxOutcome;
import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxMessageRepository;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.outbox.OutboxStatus;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.task.TaskRepository;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import com.knowsphere.task.ExecutionMode;
import com.knowsphere.task.ResultStatusDetail;
import com.knowsphere.task.ResultType;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskResultDraft;
import com.knowsphere.task.TaskStatus;
import com.knowsphere.task.TaskTransitionOutcome;
import org.springframework.boot.actuate.health.Status;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class B07MessagingReliabilitySeamTest {

    @TempDir
    static Path tempStorageRoot;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry registry) {
        registry.add("knowsphere.storage.local-root", () -> tempStorageRoot.toAbsolutePath().toString());
    }

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JdbcTemplate jdbc;
    @Autowired TaskLifecycleService lifecycle;
    @Autowired OutboxService outboxService;
    @Autowired OutboxMessageRepository repository;
    @Autowired KnowSphereMessagingProperties defaultProps;
    @Autowired OutboxTransportPort defaultTransport;
    @Autowired MessagingHealthService healthService;
    @Autowired MessagingHealthIndicator healthIndicator;
    @Autowired OutboxDeadLetterReplayService outboxReplay;
    @Autowired TaskRepository taskRepository;
    @Autowired ResourceRepository resourceRepository;

    // ---------- fake broker + fake agent harness ----------
    static class FakeBroker implements OutboxTransportPort {
        final Map<String, Deque<PublishResult.Outcome>> script = new HashMap<>();
        final List<PlatformMessageEnvelope> published = new ArrayList<>();
        final List<PlatformMessageEnvelope> agentQueue = new ArrayList<>();

        void script(UUID outboxId, PublishResult.Outcome... outcomes) {
            script.put(PlatformMessageEnvelope.messageIdFor(outboxId), new ArrayDeque<>(List.of(outcomes)));
        }

        @Override public boolean isEnabled() { return true; }

        @Override
        public PublishResult publish(PlatformMessageEnvelope e) {
            published.add(e);
            Deque<PublishResult.Outcome> q = script.get(e.messageId());
            PublishResult.Outcome o = (q == null || q.isEmpty()) ? PublishResult.Outcome.ACK : q.poll();
            // ACK and TIMEOUT(confirm lost) both mean the broker did enqueue the message.
            if (o == PublishResult.Outcome.ACK || o == PublishResult.Outcome.TIMEOUT) {
                agentQueue.add(e);
            }
            return PublishResult.of(o, null);
        }
    }

    static class MutableClock extends Clock {
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS).plusSeconds(2);
        @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId z) { return this; }
        @Override public Instant instant() { return now; }
        void advance(Duration d) { now = now.plus(d); }
    }

    static class ScopedRelay extends OutboxRelayService {
        final Set<UUID> scope = new HashSet<>();
        ScopedRelay(KnowSphereMessagingProperties p, OutboxTransportPort t, OutboxMessageRepository r, OutboxService o,
                    TaskLifecycleService l, MessagingMetrics m, Clock c) { super(p, t, r, o, l, m, c); }
        @Override
        protected List<OutboxMessageEntity> findDue(Instant now) {
            return super.findDue(now).stream().filter(m -> scope.contains(m.getAggregateId())).toList();
        }
    }

    private KnowSphereMessagingProperties enabledProps() {
        KnowSphereMessagingProperties p = new KnowSphereMessagingProperties();
        p.setEnabled(true);
        p.setTransport("in-memory");
        p.setBaseBackoff(Duration.ofSeconds(1));
        p.setMaxBackoff(Duration.ofSeconds(8));
        p.setBatchSize(10);
        return p;
    }

    private record Harness(FakeBroker broker, MutableClock clock, ScopedRelay relay, AgentEventConsumer consumer, MessagingMetrics metrics) {}

    private Harness harness() {
        FakeBroker broker = new FakeBroker();
        MutableClock clock = new MutableClock();
        KnowSphereMessagingProperties p = enabledProps();
        MessagingMetrics metrics = new MessagingMetrics();
        ScopedRelay relay = new ScopedRelay(p, broker, repository, outboxService, lifecycle, metrics, clock);
        return new Harness(broker, clock, relay, new AgentEventConsumer(lifecycle, p, metrics), metrics);
    }

    private UUID newTask(Harness h) throws Exception {
        return newTask(h, "oidc|b07-" + UUID.randomUUID());
    }

    private UUID newTask(Harness h, String sub) throws Exception {
        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("personalSpaceId").asText());
        MvcResult kb = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"B07 KB\"}"))
                .andExpect(status().isCreated()).andReturn();
        UUID kbId = UUID.fromString(objectMapper.readTree(kb.getResponse().getContentAsString()).path("id").asText());
        MvcResult t = mockMvc.perform(post("/api/v1/tasks").header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("operation", "QNA", "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()), "input", Map.of("question", "b07 seam?")))))
                .andExpect(status().isAccepted()).andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(t.getResponse().getContentAsString()).path("id").asText());
        h.relay().scope.add(taskId);
        return taskId;
    }

    private OutboxMessageEntity outboxOf(UUID taskId) { return outboxService.findByAggregate("TASK", taskId).get(0); }

    private String taskStatus(UUID taskId) {
        return jdbc.queryForObject("SELECT status FROM tasks WHERE id = ?", String.class, taskId);
    }

    private InboundAgentMessage msg(String id, UUID taskId, InboundAgentMessage.Kind k) {
        return new InboundAgentMessage(id, taskId, k, "trace-x", null, "E_FAKE", "fake failure", false, Instant.now());
    }

    // ---------- tests ----------

    @Test
    void failedScopeLookupKeepsTaskQueuedAndRetrySeesArchive() throws Exception {
        Harness h = harness();
        String sub = "oidc|scope-" + UUID.randomUUID();
        UUID id = newTask(h, sub);
        var task = taskRepository.findById(id).orElseThrow();
        String kb = objectMapper.readTree(task.getKnowledgeBaseIdsJson()).get(0).asText();
        var file = new org.springframework.mock.web.MockMultipartFile(
                "file", "scope.md", "text/markdown", "temporary scope".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var created = mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .multipart("/api/v1/knowledge-bases/" + kb + "/resources/upload")
                        .file(file).header("X-Dev-User-Subject", sub))
                .andExpect(status().isCreated()).andReturn();
        String resourceId = objectMapper.readTree(created.getResponse().getContentAsString()).get("id").asText();
        var resources = mock(ResourceRepository.class);
        when(resources.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(any(), any(), any()))
                .thenThrow(new org.springframework.dao.QueryTimeoutException("isolated scope timeout"))
                .thenAnswer(inv -> resourceRepository.findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
                        inv.getArgument(0), inv.getArgument(1), inv.getArgument(2)));
        var props = enabledProps();
        props.setTransport("amqp");
        props.setExchange("test.scope");
        props.setRoutingKey("kw.command.task.dispatch");
        RabbitTemplate template = mock(RabbitTemplate.class);
        List<Message> wire = new ArrayList<>();
        org.mockito.Mockito.doAnswer(inv -> {
            wire.add(inv.getArgument(2));
            CorrelationData correlation = inv.getArgument(3);
            correlation.getFuture().complete(new CorrelationData.Confirm(true, null));
            return null;
        }).when(template).send(any(String.class), any(String.class), any(Message.class), any(CorrelationData.class));
        var transport = new RabbitMqOutboxTransport(
                props, template, objectMapper, taskRepository, null, null, null, resources);
        var relay = new ScopedRelay(props, transport, repository, outboxService, lifecycle, h.metrics(), h.clock());
        relay.scope.add(id);
        relay.runOnce();
        assertThat(taskStatus(id)).isEqualTo("QUEUED");
        assertThat(outboxOf(id).getLastError()).contains("SCOPE_RESOLUTION_FAILED");
        assertThat(wire).isEmpty();
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .patch("/api/v1/resources/" + resourceId).header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk());
        h.clock().advance(Duration.ofSeconds(10));
        assertThat(relay.runOnce().confirmed()).isEqualTo(1);
        assertThat(taskStatus(id)).isEqualTo("DISPATCHED");
        assertThat(wire).hasSize(1);
        var payload = objectMapper.readTree(objectMapper.readTree(wire.getFirst().getBody())
                .get("opaquePayloadJson").asText());
        assertThat(payload.get("activeResourceIds").toString()).isEqualTo("[]");
        assertThat(payload.get("kwSourceIds").toString()).isEqualTo("[]");
    }

    @Test
    void fullRoundTripAckDispatchesOnlyThenAgentDrivesRunningAndTerminal() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        assertThat(taskStatus(taskId)).isEqualTo("QUEUED");

        RelayRunSummary s = h.relay().runOnce();
        assertThat(s.confirmed()).isEqualTo(1);
        assertThat(taskStatus(taskId)).isEqualTo("DISPATCHED"); // broker ACK never means RUNNING
        assertThat(outboxOf(taskId).getStatus()).isEqualTo(OutboxStatus.PUBLISHED);

        PlatformMessageEnvelope env = h.broker().agentQueue.get(0);
        assertThat(env.schemaVersion()).isEqualTo("ks-platform-msg-v1");
        assertThat(env.contractStatus()).isEqualTo("NONE/TBD");
        assertThat(env.traceId()).isNotBlank();
        assertThat(env.taskId()).isEqualTo(taskId);
        assertThat(env.opaquePayloadJson()).doesNotContain("b07 seam?");
        assertThat(env.opaquePayloadJson()).contains("\"agentContractStatus\":\"NONE/TBD\"");

        assertThat(h.consumer().onMessage(msg("agent-run-" + taskId, taskId, InboundAgentMessage.Kind.RUNNING), 1))
                .isEqualTo(InboundDisposition.PROCESSED);
        assertThat(taskStatus(taskId)).isEqualTo("RUNNING");
        assertThat(h.consumer().onMessage(msg("agent-fail-" + taskId, taskId, InboundAgentMessage.Kind.FAILED), 1))
                .isEqualTo(InboundDisposition.PROCESSED);
        assertThat(taskStatus(taskId)).isEqualTo("FAILED");
        assertThat(h.metrics().consumerCounts().get(InboundDisposition.PROCESSED)).isEqualTo(2);
    }

    @Test
    void fullRoundTripCompletionAndTerminalImmutability() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        assertThat(h.relay().runOnce().confirmed()).isEqualTo(1);
        assertThat(taskStatus(taskId)).isEqualTo("DISPATCHED");

        assertThat(h.consumer().onMessage(msg("run-" + taskId, taskId, InboundAgentMessage.Kind.RUNNING), 1))
                .isEqualTo(InboundDisposition.PROCESSED);

        TaskResultDraft draft = new TaskResultDraft(
                UUID.randomUUID(),
                ResultType.MOCK_PLACEHOLDER,
                "Fake Consumer Summary",
                "Simulated completion via B07 fake consumer",
                ResultStatusDetail.MOCK_RESULT,
                List.of(),
                List.of(),
                null,
                ExecutionMode.FAKE_AGENT_MOCK,
                true,
                "NONE/TBD",
                Instant.now()
        );
        InboundAgentMessage completed = new InboundAgentMessage(
                "done-" + taskId, taskId, InboundAgentMessage.Kind.COMPLETED,
                "trace-c", draft, null, null, false, Instant.now());

        assertThat(h.consumer().onMessage(completed, 1)).isEqualTo(InboundDisposition.PROCESSED);
        assertThat(taskStatus(taskId)).isEqualTo("SUCCEEDED");
        // Duplicate completion is idempotent
        assertThat(h.consumer().onMessage(completed, 2)).isEqualTo(InboundDisposition.DUPLICATE_IGNORED);
        // Late FAILED after terminal SUCCEEDED is rejected without regression
        assertThat(h.consumer().onMessage(msg("late-fail-" + taskId, taskId, InboundAgentMessage.Kind.FAILED), 1))
                .isEqualTo(InboundDisposition.REJECTED_STALE_STATE);
        assertThat(taskStatus(taskId)).isEqualTo("SUCCEEDED");
    }

    @Test
    void kwStartBeforePublisherConfirmationKeepsEmptyScopeResultAndEventOrder() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        jdbc.update("UPDATE tasks SET execution_mode = 'KNOWLEDGEWEAVER' WHERE id = ?", taskId);
        OutboxMessageEntity outbox = outboxOf(taskId);
        String commandId = PlatformMessageEnvelope.messageIdFor(outbox.getId());

        assertThat(h.consumer().onMessage(msg("kw-evt:outbox:" + UUID.randomUUID() + ":running",
                taskId, InboundAgentMessage.Kind.RUNNING), 1)).isEqualTo(InboundDisposition.REJECTED_STALE_STATE);
        assertThat(taskStatus(taskId)).isEqualTo("QUEUED");

        assertThat(h.consumer().onMessage(msg("kw-evt:" + commandId + ":running",
                taskId, InboundAgentMessage.Kind.RUNNING), 1)).isEqualTo(InboundDisposition.PROCESSED);
        TaskResultDraft draft = new TaskResultDraft(
                UUID.randomUUID(), ResultType.ANSWER_SUMMARY, "Empty knowledge base",
                "No indexed sources", ResultStatusDetail.INSUFFICIENT, List.of(), List.of(), null,
                ExecutionMode.KNOWLEDGEWEAVER, false, "kw-external-v1", Instant.now()
        );
        assertThat(h.consumer().onMessage(new InboundAgentMessage("kw-evt:" + commandId + ":completed",
                taskId, InboundAgentMessage.Kind.COMPLETED, "trace-c", draft, null, null, false, Instant.now()), 1))
                .isEqualTo(InboundDisposition.PROCESSED);

        assertThat(lifecycle.recordBrokerPublishConfirmation(taskId, outbox.getId(), commandId, Instant.now())
                .inboxOutcome()).isEqualTo(InboxOutcome.DUPLICATE_IGNORED);
        assertThat(outboxOf(taskId).getStatus()).isEqualTo(OutboxStatus.PUBLISHED);
        assertThat(taskStatus(taskId)).isEqualTo("SUCCEEDED");
        assertThat(jdbc.queryForList("SELECT status FROM task_events WHERE task_id = ? ORDER BY event_seq",
                String.class, taskId)).containsExactly("QUEUED", "DISPATCHED", "RUNNING", "SUCCEEDED");
    }

    @Test
    void lostConfirmRetriesWithBackoffAndRedeliveryIsDeduplicatedByConsumer() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        OutboxMessageEntity ob = outboxOf(taskId);
        h.broker().script(ob.getId(), PublishResult.Outcome.TIMEOUT, PublishResult.Outcome.NACK, PublishResult.Outcome.ACK);

        assertThat(h.relay().runOnce().retryScheduled()).isEqualTo(1);
        assertThat(taskStatus(taskId)).isEqualTo("QUEUED");
        OutboxMessageEntity after1 = outboxOf(taskId);
        assertThat(after1.getStatus()).isEqualTo(OutboxStatus.FAILED);
        assertThat(after1.getNextAttemptAt()).isEqualTo(h.clock().now.plusSeconds(1));

        // not yet due -> nothing attempted
        assertThat(h.relay().runOnce().attempted()).isZero();
        h.clock().advance(Duration.ofSeconds(1));
        assertThat(h.relay().runOnce().retryScheduled()).isEqualTo(1); // NACK
        assertThat(outboxOf(taskId).getNextAttemptAt()).isEqualTo(h.clock().now.plusSeconds(2)); // exponential
        h.clock().advance(Duration.ofSeconds(2));
        assertThat(h.relay().runOnce().confirmed()).isEqualTo(1);
        assertThat(taskStatus(taskId)).isEqualTo("DISPATCHED");

        // broker holds a duplicate (lost-confirm publish + successful publish): same messageId twice
        assertThat(h.broker().agentQueue).hasSize(2);
        assertThat(h.broker().agentQueue.get(0).messageId()).isEqualTo(h.broker().agentQueue.get(1).messageId());
        String agentMsgId = "agent-run-" + taskId;
        assertThat(h.consumer().onMessage(msg(agentMsgId, taskId, InboundAgentMessage.Kind.RUNNING), 1)).isEqualTo(InboundDisposition.PROCESSED);
        assertThat(h.consumer().onMessage(msg(agentMsgId, taskId, InboundAgentMessage.Kind.RUNNING), 2)).isEqualTo(InboundDisposition.DUPLICATE_IGNORED);
        assertThat(taskStatus(taskId)).isEqualTo("RUNNING");
    }

    @Test
    void duplicateBrokerConfirmIsIdempotent() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        h.relay().runOnce();
        OutboxMessageEntity ob = outboxOf(taskId);
        TaskTransitionOutcome dup = lifecycle.recordBrokerPublishConfirmation(
                taskId, ob.getId(), PlatformMessageEnvelope.messageIdFor(ob.getId()), Instant.now());
        assertThat(dup.inboxOutcome()).isEqualTo(InboxOutcome.DUPLICATE_IGNORED);
        assertThat(dup.currentStatus()).isEqualTo(TaskStatus.DISPATCHED);
        assertThat(taskStatus(taskId)).isEqualTo("DISPATCHED");
    }

    @Test
    void unroutableNeverMarksAcceptedThenDeadLettersThenAuditedReplayDelivers() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        OutboxMessageEntity ob = outboxOf(taskId);
        PublishResult.Outcome nr = PublishResult.Outcome.UNROUTABLE;
        h.broker().script(ob.getId(), nr, nr, nr, nr, nr);

        Duration prev = Duration.ZERO;
        for (int i = 1; i <= 5; i++) {
            RelayRunSummary s = h.relay().runOnce();
            assertThat(s.attempted()).isEqualTo(1);
            assertThat(taskStatus(taskId)).isEqualTo("QUEUED");
            if (i < 5) {
                Duration gap = Duration.between(h.clock().now, outboxOf(taskId).getNextAttemptAt());
                assertThat(gap).isGreaterThanOrEqualTo(prev);
                assertThat(gap).isLessThanOrEqualTo(Duration.ofSeconds(8));
                prev = gap;
                h.clock().advance(gap);
            } else {
                assertThat(s.deadLettered()).isEqualTo(1);
            }
        }
        assertThat(outboxOf(taskId).getStatus()).isEqualTo(OutboxStatus.DEAD_LETTERED);
        assertThat(h.broker().agentQueue).isEmpty();
        h.clock().advance(Duration.ofHours(1));
        assertThat(h.relay().runOnce().attempted()).isZero(); // dead letters are not retried automatically

        assertThatThrownBy(() -> outboxReplay.replay(ob.getId(), " ", "x")).isInstanceOf(IllegalArgumentException.class);
        outboxReplay.replay(ob.getId(), "ops-alice", "route fixed");
        assertThat(outboxReplay.audit()).hasSize(1);
        assertThat(outboxReplay.audit().get(0).actor()).isEqualTo("ops-alice");
        assertThat(outboxOf(taskId).getStatus()).isEqualTo(OutboxStatus.PENDING);

        assertThat(h.relay().runOnce().confirmed()).isEqualTo(1);
        assertThat(taskStatus(taskId)).isEqualTo("DISPATCHED");
        // replaying a non-dead-lettered message is refused
        assertThatThrownBy(() -> outboxReplay.replay(ob.getId(), "ops-alice", "again")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void outOfOrderAndStaleDeliveriesAreRejectedWithoutRegression() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        // agent RUNNING arrives before the broker confirm
        assertThat(h.consumer().onMessage(msg("early-" + taskId, taskId, InboundAgentMessage.Kind.RUNNING), 1))
                .isEqualTo(InboundDisposition.REJECTED_STALE_STATE);
        assertThat(taskStatus(taskId)).isEqualTo("QUEUED");
        h.relay().runOnce();
        assertThat(h.consumer().onMessage(msg("f-" + taskId, taskId, InboundAgentMessage.Kind.FAILED), 1)).isEqualTo(InboundDisposition.PROCESSED);
        // late RUNNING after terminal
        assertThat(h.consumer().onMessage(msg("late-" + taskId, taskId, InboundAgentMessage.Kind.RUNNING), 1))
                .isEqualTo(InboundDisposition.REJECTED_STALE_STATE);
        assertThat(taskStatus(taskId)).isEqualTo("FAILED");
    }

    @Test
    void transientFailuresRetryThenDeadLetterAndPermanentGoesStraightToDlqThenReplay() {
        TaskLifecycleService flaky = mock(TaskLifecycleService.class);
        UUID taskId = UUID.randomUUID();
        TaskTransitionOutcome ok = new TaskTransitionOutcome(InboxOutcome.PROCESSED, TaskStatus.RUNNING, "e1");
        when(flaky.recordAgentRunning(any(), any(), any()))
                .thenThrow(new IllegalStateException("db down"))
                .thenThrow(new IllegalStateException("db down"))
                .thenThrow(new IllegalStateException("db down"))
                .thenReturn(ok);
        KnowSphereMessagingProperties p = enabledProps(); // consumerMaxDeliveries = 3
        AgentEventConsumer c = new AgentEventConsumer(flaky, p, new MessagingMetrics());
        InboundAgentMessage m = msg("t-1", taskId, InboundAgentMessage.Kind.RUNNING);

        assertThat(c.onMessage(m, 1)).isEqualTo(InboundDisposition.REQUEUED_TRANSIENT);
        assertThat(c.onMessage(m, 2)).isEqualTo(InboundDisposition.REQUEUED_TRANSIENT);
        assertThat(c.onMessage(m, 3)).isEqualTo(InboundDisposition.DEAD_LETTERED);
        assertThat(c.deadLetterCount()).isEqualTo(1);

        assertThat(c.onMessage(new InboundAgentMessage(" ", taskId, InboundAgentMessage.Kind.RUNNING, null, null, null, null, false, null), 1))
                .isEqualTo(InboundDisposition.DEAD_LETTERED); // permanent, no retry
        assertThat(c.onMessage(new InboundAgentMessage("no-draft", taskId, InboundAgentMessage.Kind.COMPLETED, null, null, null, null, false, null), 1))
                .isEqualTo(InboundDisposition.DEAD_LETTERED); // permanent: missing resultDraft
        assertThat(c.deadLetterCount()).isEqualTo(3);

        UUID transientDl = c.deadLetters().stream().filter(d -> d.reason().startsWith("transient")).findFirst().orElseThrow().id();
        assertThatThrownBy(() -> c.replay(transientDl, "", "r")).isInstanceOf(IllegalArgumentException.class);
        assertThat(c.replay(transientDl, "ops-bob", "db recovered")).isEqualTo(InboundDisposition.PROCESSED);
        assertThat(c.deadLetterCount()).isEqualTo(2);
        assertThat(c.replayAudit()).hasSize(1);
        assertThat(c.replayAudit().get(0).actor()).isEqualTo("ops-bob");
    }

    @Test
    void disabledOrUnconfiguredMessagingIsSafeNoOpWithNoEgress() throws Exception {
        assertThat(defaultProps.isEnabled()).isFalse();
        assertThat(defaultTransport.isEnabled()).isFalse();
        Harness h = harness();
        UUID taskId = newTask(h);

        // disabled flag with a live transport
        KnowSphereMessagingProperties off = new KnowSphereMessagingProperties();
        ScopedRelay r1 = new ScopedRelay(off, h.broker(), repository, outboxService, lifecycle, new MessagingMetrics(), h.clock());
        r1.scope.add(taskId);
        assertThat(r1.runOnce().skippedDisabled()).isTrue();
        // enabled flag but no-op transport (unconfigured)
        ScopedRelay r2 = new ScopedRelay(enabledProps(), new NoopOutboxTransport(), repository, outboxService, lifecycle, new MessagingMetrics(), h.clock());
        r2.scope.add(taskId);
        assertThat(r2.runOnce().skippedDisabled()).isTrue();
        assertThat(h.broker().published).isEmpty();
        assertThat(taskStatus(taskId)).isEqualTo("QUEUED");
        assertThat(outboxOf(taskId).getStatus()).isEqualTo(OutboxStatus.PENDING);
        assertThat(outboxOf(taskId).getAttemptCount()).isZero();

        MessagingHealthSnapshot snap = healthService.snapshot();
        assertThat(snap.messagingEnabled()).isFalse();
        assertThat(snap.transportEnabled()).isFalse();
        assertThat(snap.outboxBacklogByStatus().get("PENDING")).isGreaterThanOrEqualTo(1);
        assertThat(snap.outboxBacklogByStatus()).containsKeys("PENDING", "PUBLISHED", "FAILED", "DEAD_LETTERED");
        assertThat(healthIndicator.health().getStatus()).isEqualTo(Status.UP);
        assertThat(defaultProps.isOutboundTargetConfigured()).isFalse();
    }

    @Test
    void metricsCountConfirmOutcomes() throws Exception {
        Harness h = harness();
        UUID taskId = newTask(h);
        h.broker().script(outboxOf(taskId).getId(), PublishResult.Outcome.NACK, PublishResult.Outcome.ACK);
        h.relay().runOnce();
        h.clock().advance(Duration.ofSeconds(5));
        h.relay().runOnce();
        assertThat(h.metrics().confirmCounts().get(PublishResult.Outcome.NACK)).isEqualTo(1);
        assertThat(h.metrics().confirmCounts().get(PublishResult.Outcome.ACK)).isEqualTo(1);
    }

    @Test
    void localRabbitMqAvailabilityIsRecordedButNotRequired() {
        boolean up;
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress("localhost", 5672), 500);
            up = true;
        } catch (Exception ex) {
            up = false;
        }
        System.out.println("B07_LOCAL_RABBITMQ_5672_AVAILABLE=" + up);
        assertThat(true).isTrue(); // never gates; no AMQP client is shipped, tests use the in-memory broker simulator
    }
}
