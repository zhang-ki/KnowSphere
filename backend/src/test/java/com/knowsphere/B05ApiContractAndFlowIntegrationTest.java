package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.agent.FakeAgentPort;
import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.outbox.OutboxStatus;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class B05ApiContractAndFlowIntegrationTest {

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
    private FakeAgentPort fakeAgentPort;

    @Autowired
    private OutboxService outboxService;

    @Test
    void fullB05SessionAndTaskLifecycleMatchesOpenApiAndFixtures() throws Exception {
        JsonNode b05Fixture = loadFixture("b05-b06-sessions-tasks.json");
        JsonNode paginationFixture = loadFixture("pagination-and-empty-states.json");
        JsonNode errorFixture = loadFixture("error-responses.json");

        String aliceSub = "oidc|b05-alice-" + UUID.randomUUID();
        MvcResult aliceMe = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", aliceSub)
                        .header("X-Dev-User-Name", "Alice B05"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode aliceMeJson = objectMapper.readTree(aliceMe.getResponse().getContentAsString());
        UUID aliceUserId = UUID.fromString(aliceMeJson.path("user").path("id").asText());
        UUID spaceId = UUID.fromString(aliceMeJson.path("personalSpaceId").asText());

        // 0. Unauthenticated requests rejected with 401 UNAUTHENTICATED
        MvcResult unauthRes = mockMvc.perform(get("/api/v1/sessions"))
                .andExpect(status().isUnauthorized())
                .andReturn();
        assertMatchesErrorEnvelopeSchema(
                objectMapper.readTree(unauthRes.getResponse().getContentAsString()),
                errorFixture.path("cases").path("unauthenticated401").path("response")
        );

        // 1. Empty sessions and empty tasks match pagination fixtures
        MvcResult emptySessionsRes = mockMvc.perform(get("/api/v1/sessions?spaceId=" + spaceId + "&page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(objectMapper.readTree(emptySessionsRes.getResponse().getContentAsString()))
                .isEqualTo(paginationFixture.path("emptySessions").path("response"));

        MvcResult emptyTasksRes = mockMvc.perform(get("/api/v1/tasks?spaceId=" + spaceId + "&page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(objectMapper.readTree(emptyTasksRes.getResponse().getContentAsString()))
                .isEqualTo(paginationFixture.path("emptyTasks").path("response"));

        // 2. Create KnowledgeBase and upload a PDF (v1 + v2) + register a WEB_PAGE resource
        MvcResult kbRes = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"2026 市场与战略库\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID kbId = UUID.fromString(objectMapper.readTree(kbRes.getResponse().getContentAsString()).path("id").asText());

        MockMultipartFile pdfV1 = new MockMultipartFile(
                "file",
                "market-v1.pdf",
                "application/pdf",
                "%PDF-1.4\nv1 content\n%%EOF\n".getBytes(StandardCharsets.UTF_8)
        );
        MvcResult fileResV1 = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(pdfV1)
                        .param("displayName", "2026 市场报告")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isCreated())
                .andReturn();
        UUID fileResourceId = UUID.fromString(objectMapper.readTree(fileResV1.getResponse().getContentAsString()).path("id").asText());

        MockMultipartFile pdfV2 = new MockMultipartFile(
                "file",
                "market-v2.pdf",
                "application/pdf",
                "%PDF-1.7\nv2 content\n%%EOF\n".getBytes(StandardCharsets.UTF_8)
        );
        MvcResult fileResV2 = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(pdfV2)
                        .param("resourceId", fileResourceId.toString())
                        .param("displayName", "2026 市场报告")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isCreated())
                .andReturn();
        UUID fileVersionV2Id = UUID.fromString(
                objectMapper.readTree(fileResV2.getResponse().getContentAsString()).path("latestVersion").path("id").asText()
        );

        MvcResult webRes = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"WEB_PAGE\",\"displayName\":\"行业报告\",\"source\":{\"url\":\"https://example.org/report\"}}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID webResourceId = UUID.fromString(objectMapper.readTree(webRes.getResponse().getContentAsString()).path("id").asText());

        // 3. Create Session via POST /api/v1/sessions (OpenAPI) and verify GET /api/v1/sessions/{id} & space alias
        String createSessionBody = objectMapper.writeValueAsString(Map.of(
                "spaceId", spaceId.toString(),
                "title", "Q4 市场规模研判"
        ));
        MvcResult createSessionRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Request-Id", "req_b05_create_session")
                        .header("X-Trace-Id", "trc_b05_create_session")
                        .header("Idempotency-Key", "idem-ses-001")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createSessionBody))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode sessionJson = objectMapper.readTree(createSessionRes.getResponse().getContentAsString());
        assertExactFieldSet(sessionJson, b05Fixture.path("createSession").path("response"));
        assertThat(sessionJson.path("spaceId").asText()).isEqualTo(spaceId.toString());
        assertThat(sessionJson.path("ownerUserId").asText()).isEqualTo(aliceUserId.toString());
        assertThat(sessionJson.path("title").asText()).isEqualTo("Q4 市场规模研判");
        assertThat(sessionJson.path("status").asText()).isEqualTo("ACTIVE");
        assertThat(sessionJson.path("taskCount").asLong()).isZero();
        assertRfc3339Utc(sessionJson.path("createdAt").asText());
        assertRfc3339Utc(sessionJson.path("updatedAt").asText());
        UUID sessionId = UUID.fromString(sessionJson.path("id").asText());

        // Verify GET /api/v1/sessions/{sessionId} and GET /api/v1/spaces/{spaceId}/sessions
        mockMvc.perform(get("/api/v1/sessions/" + sessionId)
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(sessionId.toString()))
                .andExpect(jsonPath("$.taskCount").value(0));

        mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/sessions")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(sessionId.toString()));

        // 4. Create Task 1 (QUEUED) via POST /api/v1/tasks matching createTaskQueued fixture
        String createTask1Body = objectMapper.writeValueAsString(Map.of(
                "operation", "QNA",
                "spaceId", spaceId.toString(),
                "knowledgeBaseIds", List.of(kbId.toString()),
                "sessionId", sessionId.toString(),
                "input", Map.of(
                        "question", "这些材料对 2026 年市场规模有什么共同判断？",
                        "focusHints", List.of("市场规模", "同比增速")
                )
        ));
        MvcResult createTask1Res = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Request-Id", "req_b05_create_task_1")
                        .header("X-Trace-Id", "trc_b05_create_task_1")
                        .header("Idempotency-Key", "002e4a7c-9988-4411-bb22-112233445566")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createTask1Body))
                .andExpect(status().isAccepted())
                .andReturn();
        JsonNode task1Json = objectMapper.readTree(createTask1Res.getResponse().getContentAsString());
        assertExactFieldSet(task1Json, b05Fixture.path("createTaskQueued").path("response"));
        assertExactFieldSet(task1Json.path("links"), b05Fixture.path("createTaskQueued").path("response").path("links"));
        assertExactFieldSet(task1Json.path("input"), b05Fixture.path("createTaskQueued").path("response").path("input"));
        assertThat(task1Json.path("status").asText()).isEqualTo("QUEUED");
        assertThat(task1Json.path("executionMode").asText()).isEqualTo("FAKE_AGENT_MOCK");
        assertThat(task1Json.path("result").isNull()).isTrue();
        assertThat(task1Json.path("error").isNull()).isTrue();
        assertThat(task1Json.path("finishedAt").isNull()).isTrue();
        UUID task1Id = UUID.fromString(task1Json.path("id").asText());
        assertThat(task1Json.path("links").path("self").asText()).isEqualTo("/api/v1/tasks/" + task1Id);
        assertThat(task1Json.path("links").path("events").asText()).isEqualTo("/api/v1/tasks/" + task1Id + "/events");

        // Verify OutboxMessage was written in the exact same transaction with PENDING status and opaque internal payload
        List<OutboxMessageEntity> task1Outbox = outboxService.findByAggregate("TASK", task1Id);
        assertThat(task1Outbox).hasSize(1);
        OutboxMessageEntity outbox1 = task1Outbox.get(0);
        assertThat(outbox1.getStatus()).isEqualTo(OutboxStatus.PENDING);
        assertThat(outbox1.getLogicalType()).isEqualTo("PLATFORM_TASK_SUBMITTED");
        assertThat(outbox1.getOpaquePayloadJson()).contains("\"agentContractStatus\":\"NONE/TBD\"");
        assertThat(outbox1.getOpaquePayloadJson()).doesNotContain("这些材料对 2026 年市场规模有什么共同判断？");

        // 5. Simulate FakeAgentPort full success lifecycle on Task 1 and verify GET /api/v1/tasks/{taskId} & /result
        fakeAgentPort.simulateFullSuccessLifecycle(task1Id, outbox1.getId());

        MvcResult getTask1Succeeded = mockMvc.perform(get("/api/v1/tasks/" + task1Id)
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode task1SucceededJson = objectMapper.readTree(getTask1Succeeded.getResponse().getContentAsString());
        assertExactFieldSet(task1SucceededJson, b05Fixture.path("getTaskSucceededFakeAgent").path("response"));
        assertThat(task1SucceededJson.path("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(task1SucceededJson.path("executionMode").asText()).isEqualTo("FAKE_AGENT_MOCK");
        assertThat(task1SucceededJson.path("finishedAt").asText()).isNotBlank();

        JsonNode resultNode = task1SucceededJson.path("result");
        assertExactFieldSet(resultNode, b05Fixture.path("getTaskSucceededFakeAgent").path("response").path("result"));
        assertThat(resultNode.path("resultType").asText()).isEqualTo("MOCK_PLACEHOLDER");
        assertThat(resultNode.path("statusDetail").asText()).isEqualTo("MOCK_RESULT");
        assertThat(resultNode.path("references").size()).isEqualTo(2);

        JsonNode ref0 = resultNode.path("references").get(0);
        assertExactFieldSet(ref0, b05Fixture.path("getTaskSucceededFakeAgent").path("response").path("result").path("references").get(0));
        assertThat(ref0.path("referenceType").asText()).isEqualTo("EVIDENCE_SUMMARY");
        assertThat(ref0.path("knowledgeBaseId").asText()).isEqualTo(kbId.toString());
        assertThat(ref0.path("resourceId").asText()).isEqualTo(fileResourceId.toString());
        assertThat(ref0.path("resourceVersionId").asText()).isEqualTo(fileVersionV2Id.toString());
        assertThat(ref0.path("displayLabel").asText()).isEqualTo("2026 市场报告（第 2 版）");
        assertThat(ref0.path("authorizationRequired").asBoolean()).isTrue();

        JsonNode ref1 = resultNode.path("references").get(1);
        assertExactFieldSet(ref1, b05Fixture.path("getTaskSucceededFakeAgent").path("response").path("result").path("references").get(1));
        assertThat(ref1.path("referenceType").asText()).isEqualTo("RESOURCE_LINK");
        assertThat(ref1.path("resourceId").asText()).isEqualTo(webResourceId.toString());
        assertThat(ref1.path("resourceVersionId").isNull()).isTrue();

        // Verify GET /api/v1/tasks/{taskId}/result returns explicit mock metadata
        mockMvc.perform(get("/api/v1/tasks/" + task1Id + "/result")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.taskId").value(task1Id.toString()))
                .andExpect(jsonPath("$.resultType").value("MOCK_PLACEHOLDER"))
                .andExpect(jsonPath("$.statusDetail").value("MOCK_RESULT"))
                .andExpect(jsonPath("$.executionMode").value("FAKE_AGENT_MOCK"))
                .andExpect(jsonPath("$.isMockResult").value(true))
                .andExpect(jsonPath("$.contractStatus").value("NONE/TBD"))
                .andExpect(jsonPath("$.agentContractVersion").value("NONE/TBD"));

        // A later upload changes the badge, never the original evidence target.
        assertThat(ref0.path("isHistorical").asBoolean()).isFalse();
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(new MockMultipartFile("file", "market-v3.pdf", "application/pdf",
                                "%PDF-1.7\nv3 content\n%%EOF\n".getBytes(StandardCharsets.UTF_8)))
                        .param("resourceId", fileResourceId.toString())
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isCreated());
        mockMvc.perform(get("/api/v1/tasks/" + task1Id).header("X-Dev-User-Subject", aliceSub))
                .andExpect(jsonPath("$.result.references[0].isHistorical").value(true))
                .andExpect(jsonPath("$.result.references[0].resourceVersionId").value(fileVersionV2Id.toString()));
        mockMvc.perform(get("/api/v1/tasks/" + task1Id + "/result").header("X-Dev-User-Subject", aliceSub))
                .andExpect(jsonPath("$.references[0].isHistorical").value(true));

        // 6. Create Task 2 (INVESTIGATION) via space alias POST /api/v1/spaces/{spaceId}/tasks and simulate FAILED
        String createTask2Body = objectMapper.writeValueAsString(Map.of(
                "operation", "INVESTIGATION",
                "spaceId", spaceId.toString(),
                "knowledgeBaseIds", List.of(kbId.toString()),
                "sessionId", sessionId.toString(),
                "input", Map.of(
                        "question", "请对比不同数据源的供应链风险结论并标注冲突点"
                )
        ));
        MvcResult createTask2Res = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/tasks")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createTask2Body))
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

        MvcResult getTask2Failed = mockMvc.perform(get("/api/v1/tasks/" + task2Id)
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode task2FailedJson = objectMapper.readTree(getTask2Failed.getResponse().getContentAsString());
        assertExactFieldSet(task2FailedJson, b05Fixture.path("getTaskFailed").path("response"));
        assertExactFieldSet(task2FailedJson.path("input"), b05Fixture.path("getTaskFailed").path("response").path("input"));
        assertExactFieldSet(task2FailedJson.path("error"), b05Fixture.path("getTaskFailed").path("response").path("error"));
        assertThat(task2FailedJson.path("status").asText()).isEqualTo("FAILED");
        assertThat(task2FailedJson.path("result").isNull()).isTrue();
        assertThat(task2FailedJson.path("error").path("code").asText()).isEqualTo("DEPENDENCY_UNAVAILABLE");
        assertThat(task2FailedJson.path("error").path("retryable").asBoolean()).isTrue();

        // 7. Create Task 3 (RUNNING) and test requestTaskCancel + session taskCount == 3 + list filters
        String createTask3Body = objectMapper.writeValueAsString(Map.of(
                "operation", "INVESTIGATION",
                "spaceId", spaceId.toString(),
                "knowledgeBaseIds", List.of(kbId.toString()),
                "sessionId", sessionId.toString(),
                "input", Map.of("question", "梳理合规要求变更摘要")
        ));
        MvcResult createTask3Res = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createTask3Body))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID task3Id = UUID.fromString(objectMapper.readTree(createTask3Res.getResponse().getContentAsString()).path("id").asText());
        UUID outbox3Id = outboxService.findByAggregate("TASK", task3Id).get(0).getId();

        fakeAgentPort.simulateBrokerDispatchOnly(task3Id, outbox3Id);
        fakeAgentPort.simulateRunningAndProgress(task3Id);

        // Request cancel on RUNNING task -> sets cancelRequested=true, records audit, does NOT falsely mark CANCELLED
        mockMvc.perform(post("/api/v1/tasks/" + task3Id + "/cancel")
                        .header("X-Request-Id", "req_b05_cancel_task_3")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.taskId").value(task3Id.toString()))
                .andExpect(jsonPath("$.status").value("RUNNING"))
                .andExpect(jsonPath("$.cancelRequested").value(true))
                .andExpect(jsonPath("$.remoteCancelSupported").value(false))
                .andExpect(jsonPath("$.remoteCancelStatus").value("NOT_SUPPORTED_BY_AGENT_CONTRACT"));

        // Verify listSessions shows taskCount == 3
        MvcResult listSessionsRes = mockMvc.perform(get("/api/v1/sessions?spaceId=" + spaceId + "&page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode listSessionsJson = objectMapper.readTree(listSessionsRes.getResponse().getContentAsString());
        assertExactFieldSet(listSessionsJson, b05Fixture.path("listSessions").path("response"));
        assertThat(listSessionsJson.path("items").get(0).path("taskCount").asInt()).isEqualTo(3);

        // Verify listSessionTasks & listTasks filters (status, operation/taskType, knowledgeBaseId, sessionId)
        MvcResult listSessionRunningRes = mockMvc.perform(get("/api/v1/sessions/" + sessionId + "/tasks?status=RUNNING&page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode listSessionRunningJson = objectMapper.readTree(listSessionRunningRes.getResponse().getContentAsString());
        assertExactFieldSet(listSessionRunningJson, b05Fixture.path("listSessionTasks").path("response"));
        assertThat(listSessionRunningJson.path("total").asInt()).isEqualTo(1);
        assertThat(listSessionRunningJson.path("items").get(0).path("id").asText()).isEqualTo(task3Id.toString());

        mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/tasks")
                        .param("sessionId", sessionId.toString())
                        .param("knowledgeBaseId", kbId.toString())
                        .param("taskType", "QNA")
                        .param("status", "SUCCEEDED")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(task1Id.toString()));

        // Verify audit_events for B05
        List<Map<String, Object>> audits = jdbcTemplate.queryForList(
                "SELECT action, object_type FROM audit_events WHERE request_id IN (?, ?, ?)",
                "req_b05_create_session",
                "req_b05_create_task_1",
                "req_b05_cancel_task_3"
        );
        assertThat(audits).extracting(row -> (String) row.get("action"))
                .containsExactlyInAnyOrder("SESSION_CREATED", "TASK_CREATED", "TASK_CANCEL_REQUESTED");
    }

    @Test
    void sessionCanBeRenamedArchivedAndRestoredPreservingHistoryAndRecentOrdering() throws Exception {
        String ownerSub = "oidc|sess-manage-owner-" + UUID.randomUUID();
        String viewerSub = "oidc|sess-manage-viewer-" + UUID.randomUUID();

        // Provision owner & team space + viewer member
        JsonNode ownerMe = objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        JsonNode viewerMe = objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        UUID viewerId = UUID.fromString(viewerMe.path("user").path("id").asText());

        UUID orgId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", "Session Manage Org",
                                "slug", "sess-org-" + UUID.randomUUID().toString().substring(0, 8)))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());

        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "type", "TEAM",
                                "name", "Session Manage Space",
                                "organizationId", orgId.toString()))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("userId", viewerId.toString(), "role", "VIEWER"))))
                .andExpect(status().isCreated());

        // Create two sessions
        UUID session1Id = UUID.fromString(objectMapper.readTree(mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("spaceId", spaceId.toString(), "title", "初始会话一"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());
        UUID session2Id = UUID.fromString(objectMapper.readTree(mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("spaceId", spaceId.toString(), "title", "初始会话二"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());

        // Empty PATCH -> 400; VIEWER PATCH -> 403
        mockMvc.perform(patch("/api/v1/sessions/" + session1Id)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(patch("/api/v1/sessions/" + session1Id)
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"越权修改\"}"))
                .andExpect(status().isForbidden());

        // Rename session 1 and verify persistence on GET
        mockMvc.perform(patch("/api/v1/sessions/" + session1Id)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"重命名后的会话一\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("重命名后的会话一"))
                .andExpect(jsonPath("$.status").value("ACTIVE"));
        mockMvc.perform(get("/api/v1/sessions/" + session1Id)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("重命名后的会话一"));

        // Archive session 1 -> disappears from ACTIVE list, appears in ARCHIVED list, still readable
        mockMvc.perform(patch("/api/v1/sessions/" + session1Id)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ARCHIVED"));

        mockMvc.perform(get("/api/v1/sessions?spaceId=" + spaceId + "&status=ACTIVE")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(session2Id.toString()));

        mockMvc.perform(get("/api/v1/sessions?spaceId=" + spaceId + "&status=ARCHIVED")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(session1Id.toString()))
                .andExpect(jsonPath("$.items[0].title").value("重命名后的会话一"));

        mockMvc.perform(get("/api/v1/sessions/" + session1Id + "/tasks")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk());

        // Restore session 1 -> returns to ACTIVE list
        mockMvc.perform(patch("/api/v1/sessions/" + session1Id)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"));
        mockMvc.perform(get("/api/v1/sessions?spaceId=" + spaceId + "&status=ACTIVE")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2));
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

    private void assertMatchesErrorEnvelopeSchema(JsonNode actual, JsonNode expected) {
        assertExactFieldSet(actual, expected);
        assertExactFieldSet(actual.path("error"), expected.path("error"));
        assertThat(actual.path("error").path("code").asText())
                .isEqualTo(expected.path("error").path("code").asText());
        assertThat(actual.path("error").path("requestId").asText()).isNotBlank();
        assertThat(actual.path("error").path("details").isArray()).isTrue();
    }

    private Set<String> fieldNames(JsonNode node) {
        java.util.HashSet<String> names = new java.util.HashSet<>();
        Iterator<String> it = node.fieldNames();
        while (it.hasNext()) {
            names.add(it.next());
        }
        return names;
    }

    private void assertRfc3339Utc(String timestamp) {
        assertThat(timestamp).endsWith("Z");
        Instant.parse(timestamp);
    }
}
