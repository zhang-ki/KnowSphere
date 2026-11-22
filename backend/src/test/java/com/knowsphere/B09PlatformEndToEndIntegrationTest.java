package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.agent.FakeAgentPort;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.UserRepository;
import com.knowsphere.messaging.AgentEventConsumer;
import com.knowsphere.messaging.InboundAgentMessage;
import com.knowsphere.messaging.InboundDisposition;
import com.knowsphere.messaging.KnowSphereMessagingProperties;
import com.knowsphere.messaging.MessagingMetrics;
import com.knowsphere.messaging.OutboxRelayService;
import com.knowsphere.messaging.OutboxTransportPort;
import com.knowsphere.messaging.PlatformMessageEnvelope;
import com.knowsphere.messaging.PublishResult;
import com.knowsphere.messaging.RelayRunSummary;
import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxMessageRepository;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.outbox.OutboxStatus;
import com.knowsphere.resource.ResourceObjectContent;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.task.ExecutionMode;
import com.knowsphere.task.ResultStatusDetail;
import com.knowsphere.task.ResultType;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskService;
import com.knowsphere.task.TaskStatus;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"local", "test"})
class B09PlatformEndToEndIntegrationTest {

    @TempDir
    static Path tempStorageRoot;

    @DynamicPropertySource
    static void overrideStorageRoot(DynamicPropertyRegistry registry) {
        registry.add("knowsphere.storage.local-root", () -> tempStorageRoot.toAbsolutePath().toString());
    }

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private OutboxService outboxService;

    @Autowired
    private OutboxMessageRepository outboxMessageRepository;

    @Autowired
    private TaskLifecycleService taskLifecycleService;

    @Autowired
    private TaskService taskService;

    @Autowired
    private FakeAgentPort fakeAgentPort;

    @Autowired
    private UserRepository userRepository;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    @Test
    void fullPlatformEndToEndHttpAndSseFlowWithRbacStorageOutboxAndFakeAgent() throws Exception {
        // 1. Verify clean Flyway V1+V2+V3 migrations & Actuator health/messaging endpoints over real HTTP
        Integer appliedMigrations = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM flyway_schema_history WHERE success = TRUE",
                Integer.class
        );
        assertThat(appliedMigrations).isGreaterThanOrEqualTo(3);

        ResponseEntity<String> healthRes = restTemplate.getForEntity("/actuator/health", String.class);
        assertThat(healthRes.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode healthJson = objectMapper.readTree(healthRes.getBody());
        assertThat(healthJson.path("status").asText()).isEqualTo("UP");

        ResponseEntity<String> msgHealthRes = restTemplate.getForEntity("/actuator/health/messaging", String.class);
        assertThat(msgHealthRes.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode msgHealthJson = objectMapper.readTree(msgHealthRes.getBody());
        assertThat(msgHealthJson.path("status").asText()).isEqualTo("UP");
        assertThat(msgHealthJson.path("details").path("messagingEnabled").asBoolean()).isFalse();
        assertThat(msgHealthJson.path("details").path("transportEnabled").asBoolean()).isFalse();
        assertThat(msgHealthJson.path("details").path("outboxBacklogByStatus").has("PENDING")).isTrue();

        // 2. Provision 5 space roles + 1 cross-tenant outsider via /api/v1/me
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String ownerSub = "oidc|b09-owner-" + suffix;
        String adminSub = "oidc|b09-admin-" + suffix;
        String editorSub = "oidc|b09-editor-" + suffix;
        String contributorSub = "oidc|b09-contrib-" + suffix;
        String viewerSub = "oidc|b09-viewer-" + suffix;
        String outsiderSub = "oidc|b09-outsider-" + suffix;

        JsonNode ownerMe = getMe(ownerSub);
        JsonNode adminMe = getMe(adminSub);
        JsonNode editorMe = getMe(editorSub);
        JsonNode contributorMe = getMe(contributorSub);
        JsonNode viewerMe = getMe(viewerSub);
        getMe(outsiderSub);

        UUID personalSpaceId = UUID.fromString(ownerMe.path("personalSpaceId").asText());
        UUID adminUserId = UUID.fromString(adminMe.path("user").path("id").asText());
        UUID editorUserId = UUID.fromString(editorMe.path("user").path("id").asText());
        UUID contributorUserId = UUID.fromString(contributorMe.path("user").path("id").asText());
        UUID viewerUserId = UUID.fromString(viewerMe.path("user").path("id").asText());

        // Outsider cannot view owner's personal space -> 404
        assertThat(httpGet("/api/v1/spaces/" + personalSpaceId, outsiderSub).statusCode()).isEqualTo(404);

        // 3. Create Organization & Team Space with Idempotency-Key + 409 conflict guard
        String orgKey = "org-" + suffix;
        HttpResponse<String> orgRes = httpPostJson(
                "/api/v1/organizations",
                ownerSub,
                orgKey,
                Map.of("name", "KnowSphere E2E Org " + suffix, "slug", "ks-e2e-" + suffix)
        );
        assertThat(orgRes.statusCode()).isEqualTo(201);
        UUID orgId = UUID.fromString(objectMapper.readTree(orgRes.body()).path("id").asText());

        // Same key, different payload -> 409 CONFLICT
        HttpResponse<String> orgConflict = httpPostJson(
                "/api/v1/organizations",
                ownerSub,
                orgKey,
                Map.of("name", "Different Name", "slug", "ks-e2e-diff-" + suffix)
        );
        assertThat(orgConflict.statusCode()).isEqualTo(409);

        HttpResponse<String> teamSpaceRes = httpPostJson(
                "/api/v1/spaces",
                ownerSub,
                "space-" + suffix,
                Map.of("name", "E2E Team Space", "type", "TEAM", "organizationId", orgId.toString())
        );
        assertThat(teamSpaceRes.statusCode()).isEqualTo(201);
        UUID teamSpaceId = UUID.fromString(objectMapper.readTree(teamSpaceRes.body()).path("id").asText());

        // Add ADMIN, EDITOR, CONTRIBUTOR, VIEWER members
        assertThat(httpPostJson("/api/v1/spaces/" + teamSpaceId + "/members", ownerSub, null,
                Map.of("userId", adminUserId.toString(), "role", "ADMIN")).statusCode()).isEqualTo(201);
        assertThat(httpPostJson("/api/v1/spaces/" + teamSpaceId + "/members", adminSub, null,
                Map.of("userId", editorUserId.toString(), "role", "EDITOR")).statusCode()).isEqualTo(201);
        assertThat(httpPostJson("/api/v1/spaces/" + teamSpaceId + "/members", adminSub, null,
                Map.of("userId", contributorUserId.toString(), "role", "CONTRIBUTOR")).statusCode()).isEqualTo(201);
        assertThat(httpPostJson("/api/v1/spaces/" + teamSpaceId + "/members", adminSub, null,
                Map.of("userId", viewerUserId.toString(), "role", "VIEWER")).statusCode()).isEqualTo(201);

        // Role matrix enforcement:
        // EDITOR cannot add members (403); CONTRIBUTOR cannot create KB (403); VIEWER cannot upload/submit (403)
        assertThat(httpPostJson("/api/v1/spaces/" + teamSpaceId + "/members", editorSub, null,
                Map.of("userId", contributorUserId.toString(), "role", "VIEWER")).statusCode()).isEqualTo(403);
        assertThat(httpPostJson("/api/v1/spaces/" + teamSpaceId + "/knowledge-bases", contributorSub, null,
                Map.of("name", "Denied KB")).statusCode()).isEqualTo(403);
        assertThat(httpPostJson("/api/v1/spaces/" + teamSpaceId + "/knowledge-bases", viewerSub, null,
                Map.of("name", "Viewer Denied KB")).statusCode()).isEqualTo(403);

        // 4. KnowledgeBase creation (Idempotency-Key), uploads (.pdf v1->v2, .md), web/git registration, soft-delete & archive guard
        String kbKey = "kb-" + suffix;
        HttpResponse<String> kbRes1 = httpPostJson(
                "/api/v1/spaces/" + teamSpaceId + "/knowledge-bases",
                editorSub,
                kbKey,
                Map.of("name", "E2E Knowledge Base", "description", "Platform E2E KB")
        );
        assertThat(kbRes1.statusCode()).isEqualTo(201);
        UUID kbId = UUID.fromString(objectMapper.readTree(kbRes1.body()).path("id").asText());

        // Idempotent replay returns exact same KB
        HttpResponse<String> kbResReplay = httpPostJson(
                "/api/v1/spaces/" + teamSpaceId + "/knowledge-bases",
                editorSub,
                kbKey,
                Map.of("name", "E2E Knowledge Base", "description", "Platform E2E KB")
        );
        assertThat(kbResReplay.statusCode()).isEqualTo(201);
        assertThat(objectMapper.readTree(kbResReplay.body()).path("id").asText()).isEqualTo(kbId.toString());

        // Upload PDF v1 as CONTRIBUTOR
        byte[] pdfV1Bytes = "%PDF-1.4\nKnowSphere B09 E2E v1\n%%EOF\n".getBytes(StandardCharsets.UTF_8);
        ResponseEntity<String> pdfV1Res = uploadFile(
                contributorSub, kbId, null, "e2e-doc.pdf", "application/pdf", pdfV1Bytes, "Architecture Spec", "v1"
        );
        assertThat(pdfV1Res.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(pdfV1Res.getBody()).doesNotContain("objectKey").doesNotContain(tempStorageRoot.toString());
        JsonNode pdfV1Json = objectMapper.readTree(pdfV1Res.getBody());
        UUID pdfResourceId = UUID.fromString(pdfV1Json.path("id").asText());
        assertThat(pdfV1Json.path("status").asText()).isEqualTo("STORED");
        assertThat(pdfV1Json.path("agentSyncStatus").asText()).isEqualTo("SYNC_PENDING_CONTRACT");
        assertThat(pdfV1Json.path("latestVersion").path("versionNo").asInt()).isEqualTo(1);

        // Append PDF v2
        byte[] pdfV2Bytes = "%PDF-1.4\nKnowSphere B09 E2E v2 updated\n%%EOF\n".getBytes(StandardCharsets.UTF_8);
        ResponseEntity<String> pdfV2Res = uploadFile(
                editorSub, kbId, pdfResourceId, "e2e-doc.pdf", "application/pdf", pdfV2Bytes, null, "v2"
        );
        assertThat(pdfV2Res.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        JsonNode pdfV2Json = objectMapper.readTree(pdfV2Res.getBody());
        UUID pdfV2VersionId = UUID.fromString(pdfV2Json.path("latestVersion").path("id").asText());
        assertThat(pdfV2Json.path("latestVersion").path("versionNo").asInt()).isEqualTo(2);

        HttpResponse<String> versionsRes = httpGet("/api/v1/resources/" + pdfResourceId + "/versions", viewerSub);
        assertThat(versionsRes.statusCode()).isEqualTo(200);
        assertThat(versionsRes.body()).doesNotContain("objectKey");
        JsonNode versionsJson = objectMapper.readTree(versionsRes.body());
        assertThat(versionsJson.path("total").asInt()).isEqualTo(2);
        assertThat(versionsJson.path("items").get(0).path("versionNo").asInt()).isEqualTo(2);
        assertThat(versionsJson.path("items").get(1).path("versionNo").asInt()).isEqualTo(1);

        // Upload Markdown resource & soft-delete it
        byte[] mdBytes = "# KnowSphere E2E Notes\nMarkdown upload\n".getBytes(StandardCharsets.UTF_8);
        ResponseEntity<String> mdRes = uploadFile(
                contributorSub, kbId, null, "notes.md", "text/markdown", mdBytes, "Temp Notes", "v1"
        );
        assertThat(mdRes.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        UUID mdResourceId = UUID.fromString(objectMapper.readTree(mdRes.getBody()).path("id").asText());

        HttpResponse<String> deleteMdRes = httpDelete("/api/v1/resources/" + mdResourceId, editorSub);
        assertThat(deleteMdRes.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(deleteMdRes.body()).path("status").asText()).isEqualTo("DELETED");

        // Appending version or patching deleted resource -> 422 INVALID_STATE
        assertThat(httpPatchJson("/api/v1/resources/" + mdResourceId, editorSub, Map.of("displayName", "Blocked")).statusCode())
                .isEqualTo(422);
        assertThat(uploadFile(editorSub, kbId, mdResourceId, "notes.md", "text/markdown", mdBytes, null, "v2").getStatusCode())
                .isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);

        // Register WEB_PAGE and GIT_REPOSITORY metadata (METADATA_ONLY, NOT_APPLICABLE)
        HttpResponse<String> webRes = httpPostJson("/api/v1/knowledge-bases/" + kbId + "/resources", contributorSub, null,
                Map.of("type", "WEB_PAGE", "displayName", "Public Docs", "source", Map.of("url", "https://example.com/docs")));
        assertThat(webRes.statusCode()).isEqualTo(201);
        assertThat(objectMapper.readTree(webRes.body()).path("agentSyncStatus").asText()).isEqualTo("NOT_APPLICABLE");

        HttpResponse<String> gitRes = httpPostJson("/api/v1/knowledge-bases/" + kbId + "/resources", contributorSub, null,
                Map.of("type", "GIT_REPOSITORY", "displayName", "Sample Repo",
                        "source", Map.of("repositoryUrl", "https://github.com/example/knowsphere-sample.git", "branch", "main")));
        assertThat(gitRes.statusCode()).isEqualTo(201);
        assertThat(objectMapper.readTree(gitRes.body()).path("agentSyncStatus").asText()).isEqualTo("NOT_APPLICABLE");

        // Archive guard test on a separate KB
        HttpResponse<String> archivedKbRes = httpPostJson(
                "/api/v1/spaces/" + teamSpaceId + "/knowledge-bases", editorSub, null, Map.of("name", "Archive Guard KB"));
        UUID archivedKbId = UUID.fromString(objectMapper.readTree(archivedKbRes.body()).path("id").asText());
        assertThat(httpPatchJson("/api/v1/knowledge-bases/" + archivedKbId, editorSub, Map.of("status", "ARCHIVED")).statusCode())
                .isEqualTo(200);
        assertThat(httpPostJson("/api/v1/knowledge-bases/" + archivedKbId + "/resources", editorSub, null,
                Map.of("type", "WEB_PAGE", "displayName", "Blocked", "source", Map.of("url", "https://example.com/blocked"))).statusCode())
                .isEqualTo(422);

        // 5. Session + Task creation (Idempotency-Key), Outbox -> Relay ACK -> DISPATCHED -> FakeAgentPort -> SUCCEEDED
        HttpResponse<String> sessionRes = httpPostJson(
                "/api/v1/sessions",
                contributorSub,
                "sess-" + suffix,
                Map.of("spaceId", teamSpaceId.toString(), "title", "E2E Investigation Session")
        );
        assertThat(sessionRes.statusCode()).isEqualTo(201);
        UUID sessionId = UUID.fromString(objectMapper.readTree(sessionRes.body()).path("id").asText());

        // VIEWER cannot create task -> 403; Outsider cannot create task -> 404
        Map<String, Object> taskPayload = Map.of(
                "operation", "INVESTIGATION",
                "spaceId", teamSpaceId.toString(),
                "sessionId", sessionId.toString(),
                "knowledgeBaseIds", List.of(kbId.toString()),
                "input", Map.of("question", "Summarize E2E architecture spec?", "focusHints", List.of("v2 spec"))
        );
        assertThat(httpPostJson("/api/v1/tasks", viewerSub, null, taskPayload).statusCode()).isEqualTo(403);
        assertThat(httpPostJson("/api/v1/tasks", outsiderSub, null, taskPayload).statusCode()).isEqualTo(404);

        String taskKey = "task-" + suffix;
        HttpResponse<String> taskRes = httpPostJson("/api/v1/tasks", contributorSub, taskKey, taskPayload);
        assertThat(taskRes.statusCode()).isEqualTo(202);
        JsonNode taskJson = objectMapper.readTree(taskRes.body());
        UUID taskId = UUID.fromString(taskJson.path("id").asText());
        assertThat(taskJson.path("status").asText()).isEqualTo("QUEUED");
        assertThat(taskJson.path("executionMode").asText()).isEqualTo("FAKE_AGENT_MOCK");

        // Idempotent replay returns same taskId
        HttpResponse<String> taskReplay = httpPostJson("/api/v1/tasks", contributorSub, taskKey, taskPayload);
        assertThat(taskReplay.statusCode()).isEqualTo(202);
        assertThat(objectMapper.readTree(taskReplay.body()).path("id").asText()).isEqualTo(taskId.toString());

        // Outbox message was created atomically as PENDING
        List<OutboxMessageEntity> outboxRows = outboxService.findByAggregate("TASK", taskId);
        assertThat(outboxRows).hasSize(1);
        UUID outboxId = outboxRows.get(0).getId();
        assertThat(outboxRows.get(0).getStatus()).isEqualTo(OutboxStatus.PENDING);

        // Relay Outbox via FakeBroker -> ACK moves task QUEUED -> DISPATCHED
        KnowSphereMessagingProperties relayProps = new KnowSphereMessagingProperties();
        relayProps.setEnabled(true);
        relayProps.setTransport("in-memory");
        relayProps.setBatchSize(20);
        List<PlatformMessageEnvelope> relayedEnvelopes = new ArrayList<>();
        OutboxTransportPort ackTransport = new OutboxTransportPort() {
            @Override
            public boolean isEnabled() {
                return true;
            }

            @Override
            public PublishResult publish(PlatformMessageEnvelope envelope) {
                relayedEnvelopes.add(envelope);
                return PublishResult.of(PublishResult.Outcome.ACK, "broker-ack");
            }
        };
        MessagingMetrics metrics = new MessagingMetrics();
        OutboxRelayService scopedRelay = new OutboxRelayService(
                relayProps, ackTransport, outboxMessageRepository, outboxService, taskLifecycleService, metrics, Clock.systemUTC()
        ) {
            @Override
            protected List<OutboxMessageEntity> findDue(Instant now) {
                return super.findDue(now).stream().filter(m -> m.getAggregateId().equals(taskId)).toList();
            }
        };
        RelayRunSummary summary = scopedRelay.runOnce();
        assertThat(summary.confirmed()).isEqualTo(1);
        assertThat(relayedEnvelopes).hasSize(1);
        assertThat(relayedEnvelopes.get(0).contractStatus()).isEqualTo("NONE/TBD");
        assertThat(relayedEnvelopes.get(0).opaquePayloadJson()).doesNotContain("Summarize E2E architecture spec?");

        HttpResponse<String> afterDispatch = httpGet("/api/v1/tasks/" + taskId, viewerSub);
        assertThat(afterDispatch.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(afterDispatch.body()).path("status").asText()).isEqualTo("DISPATCHED");

        // Drive FakeAgentPort execution -> RUNNING + progress(percent=null) -> AgentEventConsumer COMPLETED -> SUCCEEDED
        fakeAgentPort.simulateRunningAndProgress(taskId);
        var taskEntity = jdbcTemplate.queryForObject("SELECT status FROM tasks WHERE id = ?", String.class, taskId);
        assertThat(taskEntity).isEqualTo("RUNNING");

        // Simulate inbound completion message via AgentEventConsumer & InboxService
        AgentEventConsumer consumer = new AgentEventConsumer(taskLifecycleService, relayProps, metrics);
        var mockDraft = fakeAgentPort.buildDeterministicMockResult(
                new com.knowsphere.task.TaskEntity(
                        taskId, teamSpaceId, sessionId, contributorUserId,
                        com.knowsphere.task.TaskOperation.INVESTIGATION, "[]", "q", "[]",
                        TaskStatus.RUNNING, ExecutionMode.FAKE_AGENT_MOCK, UUID.randomUUID(),
                        false, null, null, null, null, null, Instant.now(), Instant.now(), null
                )
        );
        InboundDisposition completedDisp = consumer.onMessage(
                new InboundAgentMessage(
                        "b09-complete-" + taskId,
                        taskId,
                        InboundAgentMessage.Kind.COMPLETED,
                        "trc_b09_" + suffix,
                        mockDraft,
                        null,
                        null,
                        false,
                        Instant.now()
                ),
                1
        );
        assertThat(completedDisp).isEqualTo(InboundDisposition.PROCESSED);

        // Verify /result explicitly exposes FAKE_AGENT_MOCK + isMockResult=true + MOCK_PLACEHOLDER + NONE/TBD
        HttpResponse<String> resultRes = httpGet("/api/v1/tasks/" + taskId + "/result", viewerSub);
        assertThat(resultRes.statusCode()).isEqualTo(200);
        JsonNode resultJson = objectMapper.readTree(resultRes.body());
        assertThat(resultJson.path("executionMode").asText()).isEqualTo("FAKE_AGENT_MOCK");
        assertThat(resultJson.path("isMockResult").asBoolean()).isTrue();
        assertThat(resultJson.path("resultType").asText()).isEqualTo(ResultType.MOCK_PLACEHOLDER.name());
        assertThat(resultJson.path("statusDetail").asText()).isEqualTo(ResultStatusDetail.MOCK_RESULT.name());
        assertThat(resultJson.path("agentContractVersion").asText()).isEqualTo("NONE/TBD");
        assertThat(resultJson.path("references").isArray()).isTrue();
        assertThat(resultJson.path("references").size()).isGreaterThanOrEqualTo(1);

        // Find the FILE reference and verify pre-authorized ResultReference content access
        UUID fileRefId = null;
        for (JsonNode ref : resultJson.path("references")) {
            if (pdfResourceId.toString().equals(ref.path("resourceId").asText())) {
                fileRefId = UUID.fromString(ref.path("id").asText());
                assertThat(ref.path("resourceVersionId").asText()).isEqualTo(pdfV2VersionId.toString());
            }
        }
        assertThat(fileRefId).isNotNull();

        ActorPrincipal viewerActor = ActorPrincipal.from(userRepository.findById(viewerUserId).orElseThrow());
        try (ResourceObjectContent content = taskService.loadReferencedResourceContent(viewerActor, taskId, fileRefId)) {
            assertThat(content.versionNo()).isEqualTo(2);
            assertThat(content.content().readAllBytes()).isEqualTo(pdfV2Bytes);
        }

        // Remove viewer from team space -> ResultReference & task/SSE access immediately fail with 404
        HttpResponse<String> removeViewer = httpPatchJson(
                "/api/v1/spaces/" + teamSpaceId + "/members/" + viewerUserId,
                adminSub,
                Map.of("status", "REMOVED")
        );
        assertThat(removeViewer.statusCode()).isEqualTo(200);
        assertThat(httpGet("/api/v1/tasks/" + taskId + "/result", viewerSub).statusCode()).isEqualTo(404);
        assertThat(httpGet("/api/v1/tasks/" + taskId + "/events", viewerSub).statusCode()).isEqualTo(404);
        UUID finalFileRefId = fileRefId;
        assertThatThrownBy(() -> taskService.loadReferencedResourceContent(viewerActor, taskId, finalFileRefId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);

        // 6. Real HTTP SSE /api/v1/tasks/{taskId}/events: initial task.snapshot + Last-Event-ID reconnect + terminal immutability
        HttpResponse<String> sseInitial = httpGetSse("/api/v1/tasks/" + taskId + "/events", contributorSub, null);
        assertThat(sseInitial.statusCode()).isEqualTo(200);
        assertThat(sseInitial.headers().firstValue("Content-Type").orElse("")).contains("text/event-stream");
        List<SseFrame> initialFrames = parseSse(sseInitial.body());
        assertThat(initialFrames).hasSize(5);
        assertThat(initialFrames.get(0).event()).isEqualTo("task.snapshot");
        assertThat(initialFrames.get(1).event()).isEqualTo("task.status");
        assertThat(initialFrames.get(2).event()).isEqualTo("task.status");
        assertThat(initialFrames.get(3).event()).isEqualTo("task.progress");
        assertThat(initialFrames.get(4).event()).isEqualTo("task.completed");

        HttpResponse<String> sseReconnect = httpGetSse("/api/v1/tasks/" + taskId + "/events", contributorSub, "evt_0003");
        assertThat(sseReconnect.statusCode()).isEqualTo(200);
        List<SseFrame> resumedFrames = parseSse(sseReconnect.body());
        assertThat(resumedFrames).hasSize(2);
        assertThat(resumedFrames.get(0).id()).isEqualTo("evt_0004");
        assertThat(resumedFrames.get(1).id()).isEqualTo("evt_0005");

        // Late FAILED event must be rejected without mutating SUCCEEDED terminal state
        InboundDisposition lateFailed = consumer.onMessage(
                new InboundAgentMessage(
                        "b09-late-fail-" + taskId,
                        taskId,
                        InboundAgentMessage.Kind.FAILED,
                        "trc_late",
                        null,
                        "TIMEOUT",
                        "late failure",
                        true,
                        Instant.now()
                ),
                1
        );
        assertThat(lateFailed).isEqualTo(InboundDisposition.REJECTED_STALE_STATE);
        HttpResponse<String> finalTaskCheck = httpGet("/api/v1/tasks/" + taskId, contributorSub);
        assertThat(objectMapper.readTree(finalTaskCheck.body()).path("status").asText()).isEqualTo("SUCCEEDED");
    }

    private JsonNode getMe(String subject) throws Exception {
        HttpResponse<String> res = httpGet("/api/v1/me", subject);
        assertThat(res.statusCode()).isEqualTo(200);
        return objectMapper.readTree(res.body());
    }

    private String baseUrl() {
        return "http://127.0.0.1:" + port;
    }

    private HttpResponse<String> httpGet(String path, String subject) throws Exception {
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl() + path))
                .header("X-Dev-User-Subject", subject)
                .GET()
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private HttpResponse<String> httpGetSse(String path, String subject, String lastEventId) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl() + path))
                .header("X-Dev-User-Subject", subject)
                .header("Accept", "text/event-stream")
                .GET();
        if (lastEventId != null) {
            builder.header("Last-Event-ID", lastEventId);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private HttpResponse<String> httpPostJson(String path, String subject, String idempotencyKey, Object body) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl() + path))
                .header("X-Dev-User-Subject", subject)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body), StandardCharsets.UTF_8));
        if (idempotencyKey != null) {
            builder.header("Idempotency-Key", idempotencyKey);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private HttpResponse<String> httpPatchJson(String path, String subject, Object body) throws Exception {
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl() + path))
                .header("X-Dev-User-Subject", subject)
                .header("Content-Type", "application/json")
                .method("PATCH", HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body), StandardCharsets.UTF_8))
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private HttpResponse<String> httpDelete(String path, String subject) throws Exception {
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl() + path))
                .header("X-Dev-User-Subject", subject)
                .DELETE()
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private ResponseEntity<String> uploadFile(
            String subject,
            UUID kbId,
            UUID resourceId,
            String fileName,
            String contentType,
            byte[] content,
            String displayName,
            String sourceRevision
    ) {
        HttpHeaders partHeaders = new HttpHeaders();
        partHeaders.setContentType(MediaType.parseMediaType(contentType));
        HttpEntity<ByteArrayResource> fileEntity = new HttpEntity<>(new ByteArrayResource(content) {
            @Override
            public String getFilename() {
                return fileName;
            }
        }, partHeaders);

        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("file", fileEntity);
        if (resourceId != null) {
            body.add("resourceId", resourceId.toString());
        }
        if (displayName != null) {
            body.add("displayName", displayName);
        }
        if (sourceRevision != null) {
            body.add("sourceRevision", sourceRevision);
        }

        HttpHeaders reqHeaders = new HttpHeaders();
        reqHeaders.set("X-Dev-User-Subject", subject);
        reqHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);

        return restTemplate.postForEntity(
                "/api/v1/knowledge-bases/" + kbId + "/resources/upload",
                new HttpEntity<>(body, reqHeaders),
                String.class
        );
    }

    private record SseFrame(String id, String event, String data) {
    }

    private List<SseFrame> parseSse(String raw) {
        List<SseFrame> frames = new ArrayList<>();
        String[] blocks = raw.replace("\r\n", "\n").split("\n\n");
        for (String block : blocks) {
            if (block.isBlank()) {
                continue;
            }
            String id = null;
            String event = null;
            StringBuilder data = new StringBuilder();
            for (String line : block.split("\n")) {
                if (line.startsWith("id:")) {
                    id = line.substring(3).trim();
                } else if (line.startsWith("event:")) {
                    event = line.substring(6).trim();
                } else if (line.startsWith("data:")) {
                    if (!data.isEmpty()) {
                        data.append('\n');
                    }
                    data.append(line.substring(5).trim());
                }
            }
            if (!data.isEmpty()) {
                frames.add(new SseFrame(id, event, data.toString()));
            }
        }
        return frames;
    }
}
