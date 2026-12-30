package com.knowsphere.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.UserEntity;
import com.knowsphere.identity.UserRepository;
import com.knowsphere.outbox.OutboxService;
import java.io.IOException;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TaskSseRecoveryIntegrationTest {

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
    private OutboxService outboxService;

    @Autowired
    private TaskLifecycleService taskLifecycleService;

    @Autowired
    private TaskService taskService;

    @Autowired
    private TaskSseBroadcaster taskSseBroadcaster;

    @Autowired
    private UserRepository userRepository;

    private UUID createRunningTaskAtSeq3(String userSub, UUID spaceId, UUID kbId) throws Exception {
        MvcResult createRes = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "SSE recovery test question")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(createRes.getResponse().getContentAsString()).path("id").asText());
        UUID outboxId = outboxService.findByAggregate("TASK", taskId).get(0).getId();
        Instant now = Instant.now();
        taskLifecycleService.recordBrokerPublishConfirmation(taskId, outboxId, "msg-disp-" + taskId, now);
        taskLifecycleService.recordAgentRunning(taskId, "msg-run-" + taskId, now.plusMillis(10));
        return taskId;
    }

    private TaskResultDraft sampleCompletedDraft(String summary) {
        return new TaskResultDraft(
                UUID.randomUUID(),
                ResultType.ANSWER_SUMMARY,
                "Done",
                summary,
                ResultStatusDetail.ANSWERED,
                List.of(),
                List.of(),
                "mem://sse-test",
                ExecutionMode.FAKE_AGENT_MOCK,
                true,
                "mock-v1",
                Instant.now()
        );
    }

    @Test
    void s01AndS04UnifiedOutOfRangeFallbackAndEmptyReplayWatermarkForBothCursorInputs() throws Exception {
        String userSub = "oidc|sse-s01-s04-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "SSE Recovery KB");

        // 1. S04 on terminal task: afterSeq=9999 and Last-Event-ID=evt_9999 BOTH fall back to authoritative snapshot
        UUID doneTaskId = createRunningTaskAtSeq3(userSub, spaceId, kbId);
        taskLifecycleService.recordTaskCompleted(
                doneTaskId,
                "msg-done-" + doneTaskId,
                sampleCompletedDraft("Completed cleanly"),
                Instant.now()
        );

        MvcResult termAfterOob = mockMvc.perform(get("/api/v1/tasks/" + doneTaskId + "/events?afterSeq=9999")
                        .header("X-Dev-User-Subject", userSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        List<ParsedSseFrame> termAfterFrames = parseSseFrames(termAfterOob.getResponse().getContentAsString());
        assertThat(termAfterFrames).isNotEmpty();
        assertThat(termAfterFrames.get(0).event()).isEqualTo("task.snapshot");
        assertThat(termAfterFrames.get(0).data().path("latestEventId").asText()).isEqualTo("evt_0004");
        assertThat(termAfterFrames.get(termAfterFrames.size() - 1).event()).isEqualTo("task.completed");
        assertThat(taskSseBroadcaster.listenerCount(doneTaskId)).isZero();

        MvcResult termHeaderOob = mockMvc.perform(get("/api/v1/tasks/" + doneTaskId + "/events")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Last-Event-ID", "evt_9999")
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        List<ParsedSseFrame> termHeaderFrames = parseSseFrames(termHeaderOob.getResponse().getContentAsString());
        assertThat(termHeaderFrames).hasSameSizeAs(termAfterFrames);
        assertThat(termHeaderFrames.get(0).event()).isEqualTo("task.snapshot");
        assertThat(termHeaderFrames.get(0).data().path("latestEventId").asText()).isEqualTo("evt_0004");
        assertThat(taskSseBroadcaster.listenerCount(doneTaskId)).isZero();

        // Terminal task with cursor == latest (4) closes cleanly with empty body and zero listeners
        MvcResult termAtHead = mockMvc.perform(get("/api/v1/tasks/" + doneTaskId + "/events?afterSeq=4")
                        .header("X-Dev-User-Subject", userSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(parseSseFrames(termAtHead.getResponse().getContentAsString())).isEmpty();
        assertThat(taskSseBroadcaster.listenerCount(doneTaskId)).isZero();

        // Negative afterSeq and oversized Last-Event-ID return 400 INVALID_ARGUMENT per OpenAPI contract
        mockMvc.perform(get("/api/v1/tasks/" + doneTaskId + "/events?afterSeq=-1")
                        .header("X-Dev-User-Subject", userSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/v1/tasks/" + doneTaskId + "/events")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Last-Event-ID", "x".repeat(129))
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isBadRequest());

        // 2. S01 & S04 on running task at seq 3 using RecordingSseEmitter to assert exact emitted frames
        UUID runTaskId = createRunningTaskAtSeq3(userSub, spaceId, kbId);
        ActorPrincipal actor = toActor(userSub);
        RecordingSseEmitter emAfter = new RecordingSseEmitter();
        RecordingSseEmitter emHeader = new RecordingSseEmitter();
        RecordingSseEmitter emOobAfter = new RecordingSseEmitter();
        RecordingSseEmitter emOobHeader = new RecordingSseEmitter();

        taskService.streamTaskEvents(actor, runTaskId, null, 3L, null, emAfter);
        taskService.streamTaskEvents(actor, runTaskId, "evt_0003", null, null, emHeader);
        taskService.streamTaskEvents(actor, runTaskId, null, 9999L, null, emOobAfter);
        taskService.streamTaskEvents(actor, runTaskId, "evt_9999", null, null, emOobHeader);

        assertThat(taskSseBroadcaster.listenerCount(runTaskId)).isEqualTo(4);
        assertThat(emAfter.frames).isEmpty();
        assertThat(emHeader.frames).isEmpty();

        // Both out-of-range running subscribers immediately received snapshot with latestEventId=evt_0003 (not 9999!)
        for (RecordingSseEmitter oob : List.of(emOobAfter, emOobHeader)) {
            assertThat(oob.frames).isNotEmpty();
            assertThat(oob.frames.get(0)).contains("event:task.snapshot").contains("\"latestEventId\":\"evt_0003\"");
            assertThat(oob.completed.get()).isFalse();
        }

        // Duplicate publish of seq 3 MUST be suppressed by confirmed watermark 3 for ALL four subscribers!
        taskSseBroadcaster.publish(runTaskId, 3L, "task.status", "{\"status\":\"RUNNING\",\"dup\":true}", false);
        assertThat(emAfter.frames).isEmpty();
        assertThat(emHeader.frames).isEmpty();
        assertThat(emOobAfter.frames).noneMatch(f -> f.contains("\"dup\":true"));
        assertThat(emOobHeader.frames).noneMatch(f -> f.contains("\"dup\":true"));

        // Commit seq 4 (terminal) -> each incremental subscriber receives ONLY evt_0004 once and completes!
        taskLifecycleService.recordTaskCompleted(
                runTaskId,
                "msg-complete-s01-" + runTaskId,
                sampleCompletedDraft("OK"),
                Instant.now()
        );
        assertThat(taskSseBroadcaster.listenerCount(runTaskId)).isZero();
        for (RecordingSseEmitter inc : List.of(emAfter, emHeader)) {
            assertThat(inc.frames).hasSize(1);
            assertThat(inc.frames.get(0)).contains("id:evt_0004").contains("event:task.completed");
            assertThat(inc.completed.get()).isTrue();
        }
        for (RecordingSseEmitter oob : List.of(emOobAfter, emOobHeader)) {
            assertThat(oob.frames.get(oob.frames.size() - 1))
                    .contains("id:evt_0004")
                    .contains("event:task.completed");
            assertThat(oob.completed.get()).isTrue();
        }
    }

    @Test
    void s05TaskCompletesBetweenAuthCheckAndRegisterWithClientAtFinalSeqClosesImmediately() throws Exception {
        String userSub = "oidc|sse-s05-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "SSE S05 KB");
        UUID taskId = createRunningTaskAtSeq3(userSub, spaceId, kbId);
        ActorPrincipal actor = toActor(userSub);

        CountDownLatch authDone = new CountDownLatch(1);
        CountDownLatch taskCompleted = new CountDownLatch(1);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<?> completer = pool.submit(() -> {
                try {
                    assertThat(authDone.await(5, TimeUnit.SECONDS)).isTrue();
                    taskLifecycleService.recordTaskCompleted(
                            taskId,
                            "msg-s05-" + taskId,
                            sampleCompletedDraft("Race finished"),
                            Instant.now()
                    );
                    taskCompleted.countDown();
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            });

            RecordingSseEmitter emitter = new RecordingSseEmitter();
            taskService.streamTaskEvents(actor, taskId, null, 4L, () -> {
                authDone.countDown();
                try {
                    assertThat(taskCompleted.await(5, TimeUnit.SECONDS)).isTrue();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, emitter);
            completer.get(5, TimeUnit.SECONDS);

            // Must close immediately without waiting for SSE_TIMEOUT_MS and leave zero listeners.
            assertThat(emitter.frames).isEmpty();
            assertThat(emitter.completed.get()).isTrue();
            assertThat(taskSseBroadcaster.listenerCount(taskId)).isZero();
        } finally {
            pool.shutdownNow();
        }
    }

    private ActorPrincipal toActor(String subject) {
        UserEntity user = userRepository.findByExternalSubject(subject).orElseThrow();
        return new ActorPrincipal(
                user.getId(),
                user.getExternalSubject(),
                user.getEmail(),
                user.getDisplayName(),
                user.getStatus()
        );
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

    private List<ParsedSseFrame> parseSseFrames(String rawStream) throws Exception {
        List<ParsedSseFrame> frames = new ArrayList<>();
        String normalized = rawStream.replace("\r\n", "\n");
        for (String block : normalized.split("\n\n")) {
            String trimmed = block.trim();
            if (trimmed.isEmpty()) continue;
            String id = null;
            String event = null;
            StringBuilder dataBuilder = new StringBuilder();
            for (String line : trimmed.split("\n")) {
                if (line.startsWith("id:")) id = line.substring(3).trim();
                else if (line.startsWith("event:")) event = line.substring(6).trim();
                else if (line.startsWith("data:")) {
                    if (!dataBuilder.isEmpty()) dataBuilder.append("\n");
                    dataBuilder.append(line.substring(5).trim());
                }
            }
            if (event != null && !dataBuilder.isEmpty()) {
                frames.add(new ParsedSseFrame(id, event, objectMapper.readTree(dataBuilder.toString())));
            }
        }
        return frames;
    }

    private record ParsedSseFrame(String id, String event, JsonNode data) {
    }

    private static final class RecordingSseEmitter extends SseEmitter {
        final List<String> frames = new CopyOnWriteArrayList<>();
        final AtomicBoolean completed = new AtomicBoolean(false);

        RecordingSseEmitter() {
            super(0L);
        }

        @Override
        public void send(SseEventBuilder builder) throws IOException {
            Set<ResponseBodyEmitter.DataWithMediaType> parts = builder.build();
            StringBuilder sb = new StringBuilder();
            for (ResponseBodyEmitter.DataWithMediaType part : parts) {
                sb.append(part.getData());
            }
            frames.add(sb.toString());
        }

        @Override
        public void complete() {
            completed.set(true);
            super.complete();
        }
    }
}
