package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.agent.FakeAgentPort;
import com.knowsphere.outbox.OutboxService;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class B05SseEventStreamIntegrationTest {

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
    private FakeAgentPort fakeAgentPort;

    @Autowired
    private OutboxService outboxService;

    @Test
    void sseEndpointDeliversInitialSnapshotFullLifecycleAndLastEventIdReconnectMatchingFixture() throws Exception {
        JsonNode sseFixture = loadFixture("sse-task-events.json");

        String userSub = "oidc|b05-sse-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "SSE Test KB");

        MockMultipartFile pdf = new MockMultipartFile(
                "file",
                "report.pdf",
                "application/pdf",
                "%PDF-1.4\nsse test pdf\n%%EOF\n".getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(pdf)
                        .param("displayName", "2026 市场报告")
                        .header("X-Dev-User-Subject", userSub))
                .andExpect(status().isCreated());

        // 1. Create Task 1 and run full success lifecycle
        MvcResult createTask1Res = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "SSE normal lifecycle question?")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID task1Id = UUID.fromString(objectMapper.readTree(createTask1Res.getResponse().getContentAsString()).path("id").asText());
        UUID outbox1Id = outboxService.findByAggregate("TASK", task1Id).get(0).getId();

        fakeAgentPort.simulateFullSuccessLifecycle(task1Id, outbox1Id);

        // 2. Connect without Last-Event-ID -> receives initial task.snapshot (evt_0001) + incremental events evt_0002..evt_0005
        MvcResult initialSseRes = mockMvc.perform(get("/api/v1/tasks/" + task1Id + "/events")
                        .header("X-Dev-User-Subject", userSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        List<ParsedSseFrame> frames = parseSseFrames(initialSseRes.getResponse().getContentAsString());
        assertThat(frames).hasSize(5);

        JsonNode fixtureFrames = sseFixture.path("normalLifecycleSequence").path("frames");
        assertThat(frames.get(0).id()).isEqualTo("evt_0001");
        assertThat(frames.get(0).event()).isEqualTo("task.snapshot");
        assertExactFieldSet(frames.get(0).data(), fixtureFrames.get(0).path("data"));
        assertThat(frames.get(0).data().path("latestEventId").asText()).isEqualTo("evt_0005");

        assertThat(frames.get(1).id()).isEqualTo("evt_0002");
        assertThat(frames.get(1).event()).isEqualTo("task.status");
        assertExactFieldSet(frames.get(1).data(), fixtureFrames.get(1).path("data"));
        assertThat(frames.get(1).data().path("status").asText()).isEqualTo("DISPATCHED");
        assertThat(frames.get(1).data().path("previousStatus").asText()).isEqualTo("QUEUED");

        assertThat(frames.get(2).id()).isEqualTo("evt_0003");
        assertThat(frames.get(2).event()).isEqualTo("task.status");
        assertExactFieldSet(frames.get(2).data(), fixtureFrames.get(2).path("data"));
        assertThat(frames.get(2).data().path("status").asText()).isEqualTo("RUNNING");
        assertThat(frames.get(2).data().path("previousStatus").asText()).isEqualTo("DISPATCHED");

        assertThat(frames.get(3).id()).isEqualTo("evt_0004");
        assertThat(frames.get(3).event()).isEqualTo("task.progress");
        assertExactFieldSet(frames.get(3).data(), fixtureFrames.get(3).path("data"));
        assertThat(frames.get(3).data().path("stage").isNull()).isTrue();
        assertThat(frames.get(3).data().path("percent").isNull()).isTrue();

        assertThat(frames.get(4).id()).isEqualTo("evt_0005");
        assertThat(frames.get(4).event()).isEqualTo("task.completed");
        assertExactFieldSet(frames.get(4).data(), fixtureFrames.get(4).path("data"));
        assertThat(frames.get(4).data().path("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(frames.get(4).data().path("result").path("resultType").asText()).isEqualTo("MOCK_PLACEHOLDER");

        // 3. Reconnect with Last-Event-ID: evt_0003 -> receives ONLY evt_0004 (task.progress) and evt_0005 (task.completed)
        MvcResult resumeSseRes = mockMvc.perform(get("/api/v1/tasks/" + task1Id + "/events")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Last-Event-ID", "evt_0003")
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        List<ParsedSseFrame> resumedFrames = parseSseFrames(resumeSseRes.getResponse().getContentAsString());
        assertThat(resumedFrames).hasSize(2);
        assertThat(resumedFrames.get(0).id()).isEqualTo("evt_0004");
        assertThat(resumedFrames.get(0).event()).isEqualTo("task.progress");
        assertThat(resumedFrames.get(1).id()).isEqualTo("evt_0005");
        assertThat(resumedFrames.get(1).event()).isEqualTo("task.completed");

        // 4. Reconnect with afterSeq=4 query param -> receives ONLY evt_0005
        MvcResult afterSeqRes = mockMvc.perform(get("/api/v1/tasks/" + task1Id + "/events?afterSeq=4")
                        .header("X-Dev-User-Subject", userSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        List<ParsedSseFrame> afterSeqFrames = parseSseFrames(afterSeqRes.getResponse().getContentAsString());
        assertThat(afterSeqFrames).hasSize(1);
        assertThat(afterSeqFrames.get(0).id()).isEqualTo("evt_0005");

        // 5. Reconnect with unknown/stale Last-Event-ID -> falls back to initial task.snapshot per OpenAPI spec
        MvcResult fallbackSseRes = mockMvc.perform(get("/api/v1/tasks/" + task1Id + "/events")
                        .header("X-Dev-User-Subject", userSub)
                        .header("Last-Event-ID", "evt_unknown_9999")
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        List<ParsedSseFrame> fallbackFrames = parseSseFrames(fallbackSseRes.getResponse().getContentAsString());
        assertThat(fallbackFrames.get(0).event()).isEqualTo("task.snapshot");

        // 6. Failure lifecycle SSE stream matches failureLifecycleSequence fixture
        MvcResult createTask2Res = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "INVESTIGATION",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "SSE failure lifecycle question?")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID task2Id = UUID.fromString(objectMapper.readTree(createTask2Res.getResponse().getContentAsString()).path("id").asText());
        UUID outbox2Id = outboxService.findByAggregate("TASK", task2Id).get(0).getId();

        fakeAgentPort.simulateFailureLifecycle(
                task2Id,
                outbox2Id,
                "DEPENDENCY_UNAVAILABLE",
                "模拟执行失败：下游推理依赖暂不可用，请稍后重试或重新提交。",
                true
        );

        MvcResult failSseRes = mockMvc.perform(get("/api/v1/tasks/" + task2Id + "/events")
                        .header("X-Dev-User-Subject", userSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andReturn();
        List<ParsedSseFrame> failFrames = parseSseFrames(failSseRes.getResponse().getContentAsString());
        assertThat(failFrames).hasSize(3);
        assertThat(failFrames.get(0).event()).isEqualTo("task.snapshot");
        assertThat(failFrames.get(1).event()).isEqualTo("task.status");
        assertThat(failFrames.get(2).event()).isEqualTo("task.failed");
        assertExactFieldSet(
                failFrames.get(2).data(),
                sseFixture.path("failureLifecycleSequence").path("frames").get(1).path("data")
        );
        assertThat(failFrames.get(2).data().path("error").path("code").asText()).isEqualTo("DEPENDENCY_UNAVAILABLE");
    }

    private List<ParsedSseFrame> parseSseFrames(String rawStream) throws Exception {
        List<ParsedSseFrame> frames = new ArrayList<>();
        String normalized = rawStream.replace("\r\n", "\n");
        for (String block : normalized.split("\n\n")) {
            String trimmed = block.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            String id = null;
            String event = null;
            StringBuilder dataBuilder = new StringBuilder();
            for (String line : trimmed.split("\n")) {
                if (line.startsWith("id:")) {
                    id = line.substring(3).trim();
                } else if (line.startsWith("event:")) {
                    event = line.substring(6).trim();
                } else if (line.startsWith("data:")) {
                    if (!dataBuilder.isEmpty()) {
                        dataBuilder.append("\n");
                    }
                    dataBuilder.append(line.substring(5).trim());
                }
            }
            if (event != null && !dataBuilder.isEmpty()) {
                frames.add(new ParsedSseFrame(id, event, objectMapper.readTree(dataBuilder.toString())));
            }
        }
        return frames;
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

    private JsonNode loadFixture(String filename) throws Exception {
        Path fromBackend = Path.of("..", "contracts", "platform", "fixtures", filename);
        Path resolved = Files.exists(fromBackend)
                ? fromBackend
                : Path.of("contracts", "platform", "fixtures", filename);
        return objectMapper.readTree(Files.readString(resolved));
    }

    private void assertExactFieldSet(JsonNode actual, JsonNode expected) {
        assertThat(fieldNames(actual)).isEqualTo(fieldNames(expected));
    }

    private Set<String> fieldNames(JsonNode node) {
        java.util.HashSet<String> names = new java.util.HashSet<>();
        Iterator<String> it = node.fieldNames();
        while (it.hasNext()) {
            names.add(it.next());
        }
        return names;
    }

    private record ParsedSseFrame(String id, String event, JsonNode data) {
    }
}
