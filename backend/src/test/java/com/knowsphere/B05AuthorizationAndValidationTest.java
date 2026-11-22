package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.agent.FakeAgentPort;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.UserStatus;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.resource.ResourceObjectContent;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.task.ResultReferenceItem;
import com.knowsphere.task.TaskService;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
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
class B05AuthorizationAndValidationTest {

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

    @Autowired
    private TaskService taskService;

    @Test
    void roleMatrixAndCrossSpaceIdorProtectionForSessionsTasksAndReferences() throws Exception {
        String ownerSub = "oidc|b05-role-owner-" + UUID.randomUUID();
        String contributorSub = "oidc|b05-role-contrib-" + UUID.randomUUID();
        String viewerSub = "oidc|b05-role-viewer-" + UUID.randomUUID();
        String outsiderSub = "oidc|b05-role-outsider-" + UUID.randomUUID();

        ActorPrincipal owner = provisionActor(ownerSub, "Owner");
        ActorPrincipal contributor = provisionActor(contributorSub, "Contributor");
        ActorPrincipal viewer = provisionActor(viewerSub, "Viewer");
        ActorPrincipal outsider = provisionActor(outsiderSub, "Outsider");

        // Outsider has own space, KB, and session
        UUID outsiderSpaceId = getPersonalSpaceId(outsiderSub);
        UUID outsiderKbId = createKnowledgeBase(outsiderSub, outsiderSpaceId, "Outsider KB");
        UUID outsiderSessionId = createSession(outsiderSub, outsiderSpaceId, "Outsider Session");

        // Owner creates a TEAM space and adds Contributor + Viewer
        String orgId = createOrg(ownerSub, "b05-role-org-" + shortId());
        UUID teamSpaceId = createTeamSpace(ownerSub, orgId, "B05 Team Space");
        addMember(ownerSub, teamSpaceId, contributor.userId(), "CONTRIBUTOR");
        addMember(ownerSub, teamSpaceId, viewer.userId(), "VIEWER");

        UUID teamKbId = createKnowledgeBase(ownerSub, teamSpaceId, "Team KB");
        byte[] pdfBytes = "%PDF-1.4\nconfidential evidence\n%%EOF\n".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile pdfFile = new MockMultipartFile("file", "evidence.pdf", "application/pdf", pdfBytes);
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + teamKbId + "/resources/upload")
                        .file(pdfFile)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isCreated());

        // 1. CONTRIBUTOR can create session and submit task
        UUID teamSessionId = createSession(contributorSub, teamSpaceId, "Contributor Session");
        MvcResult createTaskRes = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", contributorSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", teamSpaceId.toString(),
                                "knowledgeBaseIds", List.of(teamKbId.toString()),
                                "sessionId", teamSessionId.toString(),
                                "input", Map.of("question", "团队资料核心结论是什么？")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(createTaskRes.getResponse().getContentAsString()).path("id").asText());
        UUID outboxId = outboxService.findByAggregate("TASK", taskId).get(0).getId();

        fakeAgentPort.simulateFullSuccessLifecycle(taskId, outboxId);

        // 2. VIEWER can read session, task, result, SSE stream, and result reference content
        mockMvc.perform(get("/api/v1/sessions/" + teamSessionId)
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/sessions/" + teamSessionId + "/tasks")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));
        mockMvc.perform(get("/api/v1/tasks/" + taskId)
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SUCCEEDED"));
        mockMvc.perform(get("/api/v1/tasks/" + taskId + "/result")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.isMockResult").value(true));
        mockMvc.perform(get("/api/v1/tasks/" + taskId + "/events")
                        .header("X-Dev-User-Subject", viewerSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk());

        JsonNode taskJson = objectMapper.readTree(
                mockMvc.perform(get("/api/v1/tasks/" + taskId).header("X-Dev-User-Subject", viewerSub))
                        .andReturn().getResponse().getContentAsString()
        );
        UUID refId = UUID.fromString(taskJson.path("result").path("references").get(0).path("id").asText());

        ResultReferenceItem refItem = taskService.getResultReference(viewer, taskId, refId);
        assertThat(refItem.id()).isEqualTo(refId);
        try (ResourceObjectContent refContent = taskService.loadReferencedResourceContent(viewer, taskId, refId)) {
            assertThat(refContent.content().readAllBytes()).isEqualTo(pdfBytes);
        }

        // 3. VIEWER cannot create session, create task, or cancel task -> 403 FORBIDDEN (ROLE_VIEWER_READ_ONLY)
        mockMvc.perform(post("/api/v1/sessions")
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "spaceId", teamSpaceId.toString(),
                                "title", "Viewer Blocked Session"
                        ))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"))
                .andExpect(jsonPath("$.error.details[0].code").value("ROLE_VIEWER_READ_ONLY"));

        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", teamSpaceId.toString(),
                                "knowledgeBaseIds", List.of(teamKbId.toString()),
                                "input", Map.of("question", "Viewer blocked task?")
                        ))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"))
                .andExpect(jsonPath("$.error.details[0].code").value("ROLE_VIEWER_READ_ONLY"));

        // 4. OUTSIDER gets 404 NOT_FOUND on all endpoints & reference resolution (no UUID existence leakage)
        mockMvc.perform(get("/api/v1/sessions?spaceId=" + teamSpaceId)
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));
        mockMvc.perform(get("/api/v1/sessions/" + teamSessionId)
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/sessions/" + teamSessionId + "/tasks")
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/tasks/" + taskId)
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/tasks/" + taskId + "/result")
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/tasks/" + taskId + "/events")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/v1/tasks/" + taskId + "/cancel")
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());

        assertThatThrownBy(() -> taskService.getResultReference(outsider, taskId, refId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);
        assertThatThrownBy(() -> taskService.loadReferencedResourceContent(outsider, taskId, refId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);

        // 5. Cross-space KB or cross-space Session in task creation is rejected with 404 NOT_FOUND
        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", teamSpaceId.toString(),
                                "knowledgeBaseIds", List.of(teamKbId.toString(), outsiderKbId.toString()),
                                "input", Map.of("question", "Cross-space KB attempt")
                        ))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", teamSpaceId.toString(),
                                "knowledgeBaseIds", List.of(teamKbId.toString()),
                                "sessionId", outsiderSessionId.toString(),
                                "input", Map.of("question", "Cross-space Session attempt")
                        ))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        // 6. When VIEWER is removed from space, previously accessible task & result reference immediately become 404 NOT_FOUND
        mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId + "/members/" + viewer.userId())
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"REMOVED\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/tasks/" + taskId)
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isNotFound());
        assertThatThrownBy(() -> taskService.loadReferencedResourceContent(viewer, taskId, refId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);
    }

    @Test
    void archivedKnowledgeBaseAndInvalidRequestArgumentsAreRejectedCleanly() throws Exception {
        String userSub = "oidc|b05-val-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(userSub);
        UUID kbId = createKnowledgeBase(userSub, spaceId, "Validation KB");

        // Empty knowledgeBaseIds -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(),
                                "input", Map.of("question", "Empty KBs?")
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // Duplicate KB IDs in knowledgeBaseIds -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString(), kbId.toString()),
                                "input", Map.of("question", "Duplicate KBs?")
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // Blank question -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "   ")
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // Unknown extra field -> 400 INVALID_ARGUMENT (additionalProperties: false)
        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"operation\":\"QNA\",\"spaceId\":\"" + spaceId + "\",\"knowledgeBaseIds\":[\"" + kbId + "\"],\"input\":{\"question\":\"q?\"},\"extraField\":123}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // Archive KB -> submitting task against ARCHIVED KB returns 422 INVALID_STATE
        mockMvc.perform(patch("/api/v1/knowledge-bases/" + kbId)
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", userSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "Task on archived KB?")
                        ))))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));
    }

    private ActorPrincipal provisionActor(String subject, String name) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", subject)
                        .header("X-Dev-User-Name", name))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode user = objectMapper.readTree(res.getResponse().getContentAsString()).path("user");
        return new ActorPrincipal(
                UUID.fromString(user.path("id").asText()),
                user.path("externalSubject").asText(),
                user.path("displayName").asText(),
                null,
                UserStatus.ACTIVE
        );
    }

    private UUID getPersonalSpaceId(String subject) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", subject))
                .andExpect(status().isOk())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).path("personalSpaceId").asText());
    }

    private String createOrg(String subject, String slug) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", subject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Org " + slug + "\",\"slug\":\"" + slug + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).path("id").asText();
    }

    private UUID createTeamSpace(String subject, String orgId, String name) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", subject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).path("id").asText());
    }

    private void addMember(String ownerSub, UUID spaceId, UUID userId, String role) throws Exception {
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + userId + "\",\"role\":\"" + role + "\"}"))
                .andExpect(status().isCreated());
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

    private String shortId() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
