package com.knowsphere.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.outbox.OutboxService;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TaskResultScopeValidationTest {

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

    @Test
    void rejectsReferencePointingToUnselectedKnowledgeBaseInSameSpace() throws Exception {
        String sub = "oidc|ref-scope-" + UUID.randomUUID();
        MvcResult meRes = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andReturn();
        UUID spaceId = UUID.fromString(objectMapper.readTree(meRes.getResponse().getContentAsString())
                .path("personalSpaceId").asText());

        UUID kbSelected = createKb(sub, spaceId, "Selected KB");
        UUID kbUnselected = createKb(sub, spaceId, "Unselected KB");

        MvcResult taskRes = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbSelected.toString()),
                                "input", Map.of("question", "Check strict KB reference scope")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(taskRes.getResponse().getContentAsString()).path("id").asText());
        UUID outboxId = outboxService.findByAggregate("TASK", taskId).get(0).getId();
        Instant now = Instant.now();
        taskLifecycleService.recordBrokerPublishConfirmation(taskId, outboxId, "msg-disp-" + taskId, now);
        taskLifecycleService.recordAgentRunning(taskId, "msg-run-" + taskId, now.plusMillis(10));

        ResultReferenceDraft outOfScopeRef = new ResultReferenceDraft(
                UUID.randomUUID(),
                ReferenceType.EVIDENCE_SUMMARY,
                kbUnselected,
                null,
                null,
                "Hello-World",
                "Hello World!",
                "README#L1-L1",
                "kw:evidence:gen:ev-1",
                true,
                false,
                null,
                null
        );
        TaskResultDraft draft = new TaskResultDraft(
                UUID.randomUUID(),
                ResultType.ANSWER_SUMMARY,
                "Scope Guard Check",
                "Answer summary",
                ResultStatusDetail.ANSWERED,
                List.of(),
                List.of(outOfScopeRef),
                null,
                ExecutionMode.KNOWLEDGEWEAVER,
                false,
                "kw-external-v1",
                Instant.now()
        );

        assertThatThrownBy(() -> taskLifecycleService.recordTaskCompleted(
                taskId, "msg-done-bad-" + taskId, draft, Instant.now()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("knowledgeBaseIds");

        // Selected KB reference succeeds cleanly
        ResultReferenceDraft validRef = new ResultReferenceDraft(
                UUID.randomUUID(),
                ReferenceType.EVIDENCE_SUMMARY,
                kbSelected,
                null,
                null,
                "octocat/Hello-World",
                "Hello World!",
                "README#L1-L1",
                "kw:evidence:gen:ev-2",
                true,
                false,
                null,
                null
        );
        TaskResultDraft okDraft = new TaskResultDraft(
                UUID.randomUUID(),
                ResultType.ANSWER_SUMMARY,
                "Scope Guard Check",
                "Answer summary",
                ResultStatusDetail.ANSWERED,
                List.of(),
                List.of(validRef),
                null,
                ExecutionMode.KNOWLEDGEWEAVER,
                false,
                "kw-external-v1",
                Instant.now()
        );
        TaskTransitionOutcome outcome = taskLifecycleService.recordTaskCompleted(
                taskId, "msg-done-ok-" + taskId, okDraft, Instant.now());
        assertThat(outcome.currentStatus()).isEqualTo(TaskStatus.SUCCEEDED);
    }

    private UUID createKb(String sub, UUID spaceId, String name) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/spaces/{spaceId}/knowledge-bases", spaceId)
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", name,
                                "description", "Scope validation test KB"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).path("id").asText());
    }
}
