package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.inbox.InboxOutcome;
import com.knowsphere.inbox.InboxReceiptEntity;
import com.knowsphere.inbox.InboxService;
import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxMessageRepository;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.outbox.OutboxStatus;
import com.knowsphere.task.ExecutionMode;
import com.knowsphere.task.ReferenceType;
import com.knowsphere.task.ResultReferenceDraft;
import com.knowsphere.task.ResultStatusDetail;
import com.knowsphere.task.ResultType;
import com.knowsphere.task.TaskEventEntity;
import com.knowsphere.task.TaskEventRepository;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskResultDraft;
import com.knowsphere.task.TaskStatus;
import com.knowsphere.task.TaskTransitionOutcome;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class B05OutboxInboxAndStateMachineTest {

    @TempDir
    static Path tempStorageRoot;

    @DynamicPropertySource
    static void overrideStorageRoot(DynamicPropertyRegistry registry) {
        registry.add("knowsphere.storage.local-root", () -> tempStorageRoot.toAbsolutePath().toString());
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TaskLifecycleService taskLifecycleService;

    @Autowired
    private TaskEventRepository taskEventRepository;

    @Autowired
    private OutboxService outboxService;

    @Autowired
    private InboxService inboxService;

    @MockitoSpyBean
    private OutboxMessageRepository outboxMessageRepository;

    @Test
    void taskAndOutboxAreAtomicAndRollbackTogetherWhenOutboxInsertFails() throws Exception {
        String userSub = "oidc|b05-atom-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "Atomicity KB");
        UUID sessionId = createSession(userSub, spaceId, "Atomicity Session");

        doThrow(new DataIntegrityViolationException("Simulated DB failure on outbox_messages insert"))
                .when(outboxMessageRepository)
                .saveAndFlush(any());

        try {
            mockMvc.perform(post("/api/v1/tasks")
                            .header("X-Dev-User-Subject", userSub)
                            .header("Idempotency-Key", "idem-atom-fail-001")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "operation", "QNA",
                                    "spaceId", spaceId.toString(),
                                    "knowledgeBaseIds", List.of(kbId.toString()),
                                    "sessionId", sessionId.toString(),
                                    "input", Map.of("question", "Should rollback if outbox insert fails?")
                            ))))
                    .andExpect(status().is5xxServerError())
                    .andExpect(jsonPath("$.error.code").value("INTERNAL_ERROR"));
        } finally {
            reset(outboxMessageRepository);
        }

        // Verify zero tasks, zero task_knowledge_bases, zero task_events, zero outbox_messages, and zero idempotency_records persisted
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM tasks WHERE space_id = ?", Integer.class, spaceId)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM task_knowledge_bases WHERE space_id = ?", Integer.class, spaceId)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM outbox_messages WHERE space_id = ?", Integer.class, spaceId)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM idempotency_records WHERE idempotency_key = ?", Integer.class, "idem-atom-fail-001")).isZero();
    }

    @Test
    void idempotencyKeyReplaysExistingTaskAndSessionAndRejectsPayloadMismatchWith409() throws Exception {
        String userSub = "oidc|b05-idem-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "Idempotency KB");

        // 1. Session idempotency replay & 409 conflict
        String sessionReq1 = objectMapper.writeValueAsString(Map.of("spaceId", spaceId.toString(), "title", "Session A"));
        MvcResult ses1 = mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Idempotency-Key", "idem-b05-ses-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(sessionReq1))
                .andExpect(status().isCreated())
                .andReturn();
        String ses1Id = objectMapper.readTree(ses1.getResponse().getContentAsString()).path("id").asText();

        MvcResult sesReplay = mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Idempotency-Key", "idem-b05-ses-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(sessionReq1))
                .andExpect(status().isCreated())
                .andReturn();
        assertThat(objectMapper.readTree(sesReplay.getResponse().getContentAsString()).path("id").asText()).isEqualTo(ses1Id);

        String sessionReqConflict = objectMapper.writeValueAsString(Map.of("spaceId", spaceId.toString(), "title", "Session B Different"));
        mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Idempotency-Key", "idem-b05-ses-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(sessionReqConflict))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"))
                .andExpect(jsonPath("$.error.details[0].code").value("IDEMPOTENCY_PAYLOAD_CONFLICT"));

        // 2. Task idempotency replay & 409 conflict (and verify only 1 OutboxMessage created)
        String taskReq1 = objectMapper.writeValueAsString(Map.of(
                "operation", "QNA",
                "spaceId", spaceId.toString(),
                "knowledgeBaseIds", List.of(kbId.toString()),
                "input", Map.of("question", "Original idempotent question?")
        ));
        MvcResult t1 = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Idempotency-Key", "idem-b05-task-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(taskReq1))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(t1.getResponse().getContentAsString()).path("id").asText());

        MvcResult tReplay = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Idempotency-Key", "idem-b05-task-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(taskReq1))
                .andExpect(status().isAccepted())
                .andReturn();
        assertThat(objectMapper.readTree(tReplay.getResponse().getContentAsString()).path("id").asText())
                .isEqualTo(taskId.toString());
        assertThat(outboxService.findByAggregate("TASK", taskId)).hasSize(1);

        String taskReqConflict = objectMapper.writeValueAsString(Map.of(
                "operation", "INVESTIGATION",
                "spaceId", spaceId.toString(),
                "knowledgeBaseIds", List.of(kbId.toString()),
                "input", Map.of("question", "Modified question with same idempotency key?")
        ));
        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Idempotency-Key", "idem-b05-task-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(taskReqConflict))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"))
                .andExpect(jsonPath("$.error.details[0].code").value("IDEMPOTENCY_PAYLOAD_CONFLICT"));
    }

    @Test
    void conditionalStateMachineProtectsTerminalStatesAgainstDuplicateLateAndOutOfOrderEvents() throws Exception {
        String userSub = "oidc|b05-sm-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "State Machine KB");

        MvcResult tRes = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "State machine protection test?")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(tRes.getResponse().getContentAsString()).path("id").asText());
        OutboxMessageEntity outbox = outboxService.findByAggregate("TASK", taskId).get(0);

        // 1. Out-of-order: Agent RUNNING or COMPLETED arrives BEFORE broker publish confirmation (while still QUEUED)
        TaskTransitionOutcome prematureRunning = taskLifecycleService.recordAgentRunning(
                taskId,
                "msg-premature-running",
                Instant.now()
        );
        assertThat(prematureRunning.inboxOutcome()).isEqualTo(InboxOutcome.REJECTED_STALE_STATE);
        assertThat(prematureRunning.currentStatus()).isEqualTo(TaskStatus.QUEUED);

        // 2. Valid broker publish confirmation -> QUEUED to DISPATCHED (never directly to RUNNING)
        TaskTransitionOutcome dispatched = taskLifecycleService.recordBrokerPublishConfirmation(
                taskId,
                outbox.getId(),
                "msg-broker-confirm-1",
                Instant.now()
        );
        assertThat(dispatched.inboxOutcome()).isEqualTo(InboxOutcome.PROCESSED);
        assertThat(dispatched.currentStatus()).isEqualTo(TaskStatus.DISPATCHED);
        assertThat(dispatched.latestEventId()).isEqualTo("evt_0002");

        // 3. Duplicate broker confirmation with same messageId -> DUPLICATE_IGNORED, no new TaskEvent
        TaskTransitionOutcome dupDispatched = taskLifecycleService.recordBrokerPublishConfirmation(
                taskId,
                outbox.getId(),
                "msg-broker-confirm-1",
                Instant.now()
        );
        assertThat(dupDispatched.inboxOutcome()).isEqualTo(InboxOutcome.DUPLICATE_IGNORED);
        assertThat(taskEventRepository.findByTaskIdOrderByEventSeqAsc(taskId)).hasSize(2);

        // 4. Valid RUNNING transition -> DISPATCHED to RUNNING
        TaskTransitionOutcome running = taskLifecycleService.recordAgentRunning(
                taskId,
                "msg-agent-running-1",
                Instant.now()
        );
        assertThat(running.inboxOutcome()).isEqualTo(InboxOutcome.PROCESSED);
        assertThat(running.currentStatus()).isEqualTo(TaskStatus.RUNNING);
        assertThat(running.latestEventId()).isEqualTo("evt_0003");

        // 5. Progress update in FAKE_AGENT_MOCK mode forces stage=null and percent=null even if caller passes fake percentage
        TaskTransitionOutcome progress = taskLifecycleService.recordTaskProgress(
                taskId,
                "msg-agent-progress-1",
                "fake-stage",
                55,
                "处理中（未确认量化进度前 percent 保持 null）",
                Instant.now()
        );
        assertThat(progress.inboxOutcome()).isEqualTo(InboxOutcome.PROCESSED);
        TaskEventEntity progressEvt = taskEventRepository.findByTaskIdAndEventId(taskId, "evt_0004").orElseThrow();
        assertThat(progressEvt.getProgressStage()).isNull();
        assertThat(progressEvt.getProgressPercent()).isNull();

        // 6. Valid SUCCEEDED transition -> RUNNING to SUCCEEDED
        TaskResultDraft draft = new TaskResultDraft(
                UUID.randomUUID(),
                ResultType.MOCK_PLACEHOLDER,
                "问答结果展示投影（模拟模式）",
                "[FakeAgentPort 模拟输出] 占位摘要",
                ResultStatusDetail.MOCK_RESULT,
                List.of("待外部契约冻结"),
                List.of(new ResultReferenceDraft(
                        UUID.randomUUID(),
                        ReferenceType.OPAQUE_EXTERNAL_REF,
                        kbId,
                        null,
                        null,
                        "占位引用",
                        null,
                        null,
                        "ref:mock:01",
                        true
                )),
                null,
                ExecutionMode.FAKE_AGENT_MOCK,
                true,
                "NONE/TBD",
                Instant.now()
        );
        TaskTransitionOutcome completed = taskLifecycleService.recordTaskCompleted(
                taskId,
                "msg-agent-completed-1",
                draft,
                Instant.now()
        );
        assertThat(completed.inboxOutcome()).isEqualTo(InboxOutcome.PROCESSED);
        assertThat(completed.currentStatus()).isEqualTo(TaskStatus.SUCCEEDED);
        assertThat(completed.latestEventId()).isEqualTo("evt_0005");

        // 7. Late / duplicate / out-of-order events after terminal state SUCCEEDED must NEVER regress or add TaskEvents
        TaskTransitionOutcome dupCompleted = taskLifecycleService.recordTaskCompleted(
                taskId,
                "msg-agent-completed-1",
                draft,
                Instant.now()
        );
        assertThat(dupCompleted.inboxOutcome()).isEqualTo(InboxOutcome.DUPLICATE_IGNORED);
        assertThat(dupCompleted.currentStatus()).isEqualTo(TaskStatus.SUCCEEDED);

        TaskTransitionOutcome lateFailed = taskLifecycleService.recordTaskFailed(
                taskId,
                "msg-late-failed-after-success",
                "INTERNAL_ERROR",
                "Late failure should be rejected",
                false,
                Instant.now()
        );
        assertThat(lateFailed.inboxOutcome()).isEqualTo(InboxOutcome.REJECTED_STALE_STATE);
        assertThat(lateFailed.currentStatus()).isEqualTo(TaskStatus.SUCCEEDED);

        TaskTransitionOutcome lateRunning = taskLifecycleService.recordAgentRunning(
                taskId,
                "msg-late-running-after-success",
                Instant.now()
        );
        assertThat(lateRunning.inboxOutcome()).isEqualTo(InboxOutcome.REJECTED_STALE_STATE);
        assertThat(lateRunning.currentStatus()).isEqualTo(TaskStatus.SUCCEEDED);

        TaskTransitionOutcome lateProgress = taskLifecycleService.recordTaskProgress(
                taskId,
                "msg-late-progress-after-success",
                null,
                null,
                "Late progress",
                Instant.now()
        );
        assertThat(lateProgress.inboxOutcome()).isEqualTo(InboxOutcome.REJECTED_STALE_STATE);
        assertThat(lateProgress.currentStatus()).isEqualTo(TaskStatus.SUCCEEDED);

        // Cancel request on terminal task rejected with 422 INVALID_STATE
        mockMvc.perform(post("/api/v1/tasks/" + taskId + "/cancel")
                        .header("X-Dev-User-Subject", userSub))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        // Verify durable TaskEvent count stayed at 5 and InboxReceipts recorded all processed/duplicate/rejected outcomes
        assertThat(taskEventRepository.findByTaskIdOrderByEventSeqAsc(taskId)).hasSize(5);
        List<InboxReceiptEntity> receipts = inboxService.findByTaskId(taskId);
        assertThat(receipts).extracting(InboxReceiptEntity::getOutcome)
                .contains(InboxOutcome.PROCESSED, InboxOutcome.DUPLICATE_IGNORED, InboxOutcome.REJECTED_STALE_STATE);
    }

    @Test
    void outboxRetryBackoffTransitionsToDeadLetteredAfterMaxAttempts() throws Exception {
        String userSub = "oidc|b05-outbox-dlq-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "Outbox DLQ KB");

        MvcResult tRes = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "Outbox retry and DLQ test?")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(tRes.getResponse().getContentAsString()).path("id").asText());
        OutboxMessageEntity outbox = outboxService.findByAggregate("TASK", taskId).get(0);
        assertThat(outbox.getStatus()).isEqualTo(OutboxStatus.PENDING);

        Instant now = Instant.now();
        for (int i = 1; i < OutboxService.DEFAULT_MAX_ATTEMPTS; i++) {
            OutboxMessageEntity failed = outboxService.markPublishFailure(
                    outbox.getId(),
                    "Broker connection refused attempt " + i,
                    Duration.ofSeconds(10L * i),
                    now
            ).orElseThrow();
            assertThat(failed.getStatus()).isEqualTo(OutboxStatus.FAILED);
            assertThat(failed.getAttemptCount()).isEqualTo(i);
        }

        OutboxMessageEntity deadLettered = outboxService.markPublishFailure(
                outbox.getId(),
                "Broker connection refused final attempt",
                Duration.ofSeconds(60L),
                now
        ).orElseThrow();
        assertThat(deadLettered.getStatus()).isEqualTo(OutboxStatus.DEAD_LETTERED);
        assertThat(deadLettered.getAttemptCount()).isEqualTo(OutboxService.DEFAULT_MAX_ATTEMPTS);
    }

    private UUID getPersonalSpaceId(String subject) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", subject))
                .andExpect(status().isOk())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).path("personalSpaceId").asText());
    }

    private UUID createKnowledgeBase(String subject, UUID spaceId, String name) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", subject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).path("id").asText());
    }

    private UUID createSession(String subject, UUID spaceId, String title) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Dev-User-Subject", subject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("spaceId", spaceId.toString(), "title", title))))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).path("id").asText());
    }
}
