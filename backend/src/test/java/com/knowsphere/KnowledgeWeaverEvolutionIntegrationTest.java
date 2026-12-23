package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.knowledgeweaver.KnowledgeWeaverClient;
import com.knowsphere.knowledgeweaver.KnowledgeWeaverRefreshReconciler;
import com.knowsphere.messaging.AgentEventConsumer;
import com.knowsphere.messaging.InboundAgentMessage;
import com.knowsphere.messaging.InboundDisposition;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.resource.AgentSyncStatus;
import com.knowsphere.resource.ResourceEntity;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceSyncStateService;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.space.SpaceRole;
import com.knowsphere.task.ExecutionMode;
import com.knowsphere.task.ReferenceType;
import com.knowsphere.task.ResultReferenceDraft;
import com.knowsphere.task.ResultStatusDetail;
import com.knowsphere.task.ResultType;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskResultDraft;
import com.knowsphere.task.IntentTraceItem;
import com.knowsphere.task.ToolTraceItem;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class KnowledgeWeaverEvolutionIntegrationTest {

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
    private AgentEventConsumer agentEventConsumer;

    @Autowired
    private ResourceRepository resourceRepository;

    @Autowired
    private TaskLifecycleService taskLifecycleService;

    @Autowired
    private OutboxService outboxService;

    @Autowired
    private KnowledgeWeaverRefreshReconciler refreshReconciler;

    @Autowired
    private ResourceSyncStateService resourceSyncStateService;

    @MockitoBean
    private KnowledgeWeaverClient kwClient;

    @BeforeEach
    void setUp() {
        reset(kwClient);
    }

    @Test
    void githubRegistrationRefreshAndEvolutionProxyEnforceRbacAndMapAllPayloads() throws Exception {
        String ownerSub = "oidc|kw-evo-owner-" + UUID.randomUUID();
        String viewerSub = "oidc|kw-evo-viewer-" + UUID.randomUUID();
        String outsiderSub = "oidc|kw-evo-outsider-" + UUID.randomUUID();

        provisionUser(ownerSub);
        UUID viewerId = provisionUser(viewerSub);
        provisionUser(outsiderSub);

        UUID teamSpaceId = createTeamSpace(ownerSub);
        addMember(ownerSub, teamSpaceId, viewerId, SpaceRole.VIEWER);
        UUID kbId = createKnowledgeBase(ownerSub, teamSpaceId, "GitHub Evolution KB");

        // 1. Register a public repository with refKind and refName.
        MvcResult regRes = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "type", "GIT_REPOSITORY",
                                "displayName", "Auth Service Repo",
                                "source", Map.of(
                                        "repositoryUrl", "https://github.com/acme/auth-service",
                                        "refKind", "branch",
                                        "refName", "main",
                                        "isPrivate", false
                                )
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.sourceMetadata.refKind").value("branch"))
                .andExpect(jsonPath("$.sourceMetadata.refName").value("main"))
                .andExpect(jsonPath("$.sourceMetadata.branch").value("main"))
                .andExpect(jsonPath("$.sourceMetadata.isPrivate").value(false))
                .andReturn();
        UUID gitResId = UUID.fromString(objectMapper.readTree(regRes.getResponse().getContentAsString()).path("id").asText());

        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"type":"GIT_REPOSITORY","displayName":"Private repo",
                                 "source":{"repositoryUrl":"https://github.com/acme/private","isPrivate":true}}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.message").value("当前仅支持导入公开 GitHub 仓库。"));

        // Validation: invalid refKind rejected -> 400; GitHub fields on WEB_PAGE rejected -> 400
        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"GIT_REPOSITORY\",\"displayName\":\"Bad Ref\",\"source\":{\"repositoryUrl\":\"https://github.com/acme/bad\",\"refKind\":\"invalid\"}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"WEB_PAGE\",\"displayName\":\"Bad Web\",\"source\":{\"url\":\"https://example.org\",\"isPrivate\":true}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // 2. Refresh when KW not configured returns 503 DEPENDENCY_UNAVAILABLE
        when(kwClient.isConfigured()).thenReturn(false);
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/refresh")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.code").value("DEPENDENCY_UNAVAILABLE"));

        // 3. Configure KW mock: first refresh registers GitHub repo in KW and persists kwSourceId + commitSha
        String kwSourceId = "aaaaaaaa-1111-4111-8111-111111111111";
        String v1Sha = "1111111111111111111111111111111111111111";
        String v2Sha = "2222222222222222222222222222222222222222";
        when(kwClient.isConfigured()).thenReturn(true);
        when(kwClient.listSources(eq(teamSpaceId.toString()), eq("github"))).thenReturn(List.of());
        when(kwClient.registerGitHubSource(anyMap())).thenReturn(objectMapper.readTree("""
                {
                  "source": {"id": "%s"},
                  "sync": {"commit_sha": "%s", "tree_sha": "tree1", "branch": "main", "tag": null, "changed": true},
                  "job": {"job_id": "job-1", "state": "succeeded"}
                }
                """.formatted(kwSourceId, v1Sha)));

        // VIEWER cannot refresh -> 403; OUTSIDER gets 404 (never touches KW)
        clearInvocations(kwClient);
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/refresh")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/refresh")
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        verifyNoInteractions(kwClient);

        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/refresh")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refKind\":\"branch\",\"refName\":\"main\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.resourceId").value(gitResId.toString()))
                .andExpect(jsonPath("$.kwSourceId").value(kwSourceId))
                .andExpect(jsonPath("$.syncStatus").value("SYNCED"))
                .andExpect(jsonPath("$.changed").value(true))
                .andExpect(jsonPath("$.commitSha").value(v1Sha))
                .andExpect(jsonPath("$.jobState").value("succeeded"));

        // Verify GET /api/v1/resources/{id} now exposes kwSourceId, latestCommitSha, KW_SYNCED, SYNCED
        mockMvc.perform(get("/api/v1/resources/" + gitResId)
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNCED"))
                .andExpect(jsonPath("$.sourceMetadata.registrationMode").value("KW_SYNCED"))
                .andExpect(jsonPath("$.sourceMetadata.kwSourceId").value(kwSourceId))
                .andExpect(jsonPath("$.sourceMetadata.latestCommitSha").value(v1Sha))
                .andExpect(jsonPath("$.sourceMetadata.lastSyncedAt").isNotEmpty());

        // Subsequent refresh uses kwSourceId directly and sends corpus_id = teamSpaceId
        when(kwClient.refreshSource(eq(kwSourceId), anyMap())).thenReturn(objectMapper.readTree("""
                {
                  "source_id": "%s",
                  "changed": true,
                  "previous_commit_sha": "%s",
                  "commit_sha": "%s",
                  "tree_sha": "tree2",
                  "branch": "main",
                  "tag": null,
                  "job": {"job_id": "job-2", "state": "succeeded"}
                }
                """.formatted(kwSourceId, v1Sha, v2Sha)));

        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/refresh")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.previousCommitSha").value(v1Sha))
                .andExpect(jsonPath("$.commitSha").value(v2Sha));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> refreshBodyCaptor = ArgumentCaptor.forClass(Map.class);
        verify(kwClient).refreshSource(eq(kwSourceId), refreshBodyCaptor.capture());
        assertThat(refreshBodyCaptor.getValue()).containsEntry("corpus_id", teamSpaceId.toString());

        // 4. Test Revisions proxy (VIEWER allowed, OUTSIDER -> 404; supports since/until/offset pagination)
        when(kwClient.listSourceRevisions(
                eq(kwSourceId), eq(teamSpaceId.toString()), isNull(), isNull(), isNull(), isNull(), eq(0), eq(50)))
                .thenReturn(objectMapper.readTree("""
                        {
                          "source_id": "%s",
                          "source_name": "Auth Service Repo",
                          "total_revisions": 2,
                          "offset": 0,
                          "limit": 50,
                          "has_more": false,
                          "next_offset": null,
                          "current_revision_id": "rev-v2",
                          "revisions": [
                            {
                              "revision_id": "rev-v2",
                              "source_id": "%s",
                              "origin_type": "github",
                              "commit_sha": "%s",
                              "branch": "main",
                              "parent_commit": "%s",
                              "manifest_hash": "hash2",
                              "imported_at": "2026-12-08T02:00:00Z",
                              "revision_status": "ready",
                              "file_count": 5,
                              "is_current": true,
                              "generation_ids": ["gen-2"],
                              "metadata": {}
                            }
                          ]
                        }
                        """.formatted(kwSourceId, kwSourceId, v2Sha, v1Sha)));

        when(kwClient.listSourceRevisions(
                eq(kwSourceId),
                eq(teamSpaceId.toString()),
                isNull(),
                isNull(),
                eq("2026-12-01"),
                eq("2026-12-09"),
                eq(1),
                eq(1)))
                .thenReturn(objectMapper.readTree("""
                        {
                          "source_id": "%s",
                          "source_name": "Auth Service Repo",
                          "total_revisions": 3,
                          "offset": 1,
                          "limit": 1,
                          "has_more": true,
                          "next_offset": 2,
                          "current_revision_id": "rev-v2",
                          "revisions": []
                        }
                        """.formatted(kwSourceId)));

        mockMvc.perform(get("/api/v1/resources/" + gitResId + "/revisions")
                        .param("since", "2026-12-01")
                        .param("until", "2026-12-09")
                        .param("offset", "1")
                        .param("limit", "1")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalRevisions").value(3))
                .andExpect(jsonPath("$.offset").value(1))
                .andExpect(jsonPath("$.limit").value(1))
                .andExpect(jsonPath("$.hasMore").value(true))
                .andExpect(jsonPath("$.nextOffset").value(2));

        mockMvc.perform(get("/api/v1/resources/" + gitResId + "/revisions")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resourceId").value(gitResId.toString()))
                .andExpect(jsonPath("$.kwSourceId").value(kwSourceId))
                .andExpect(jsonPath("$.totalRevisions").value(2))
                .andExpect(jsonPath("$.currentRevisionId").value("rev-v2"))
                .andExpect(jsonPath("$.revisions[0].commitSha").value(v2Sha))
                .andExpect(jsonPath("$.revisions[0].isCurrent").value(true));

        mockMvc.perform(get("/api/v1/resources/" + gitResId + "/revisions")
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());

        // 5. Test 5-layer Version Diff & Impact Analysis proxy
        when(kwClient.diffSourceVersions(eq(kwSourceId), anyMap())).thenReturn(objectMapper.readTree("""
                {
                  "source_id": "%s",
                  "source_name": "Auth Service Repo",
                  "from_revision_id": "rev-v1",
                  "to_revision_id": "rev-v2",
                  "from_commit_sha": "%s",
                  "to_commit_sha": "%s",
                  "detail_level": "full",
                  "file_count_before": 4,
                  "file_count_after": 5,
                  "files_added": 1,
                  "files_deleted": 0,
                  "files_modified": 2,
                  "files_renamed": 1,
                  "file_diffs": [{"path": "app/auth.py", "change_type": "modified", "lines_added": 8, "lines_removed": 2, "from_evidence_ids": ["ev-old"], "to_evidence_ids": ["ev-new"]}],
                  "text_hunks": [{"path": "app/auth.py", "old_start": 1, "old_count": 3, "new_start": 1, "new_count": 5, "lines": ["-def verify_token(token):", "+def verify_token(token, strict: bool = True):"], "from_evidence_id": "ev-old", "to_evidence_id": "ev-new"}],
                  "code_changes": [{"path": "app/auth.py", "symbol_kind": "function", "symbol_name": "verify_token", "change_type": "modified", "detail": "Added strict parameter", "old_signature": "(token)", "new_signature": "(token, strict: bool = True)"}],
                  "call_changes": [{"path": "app/auth.py", "caller": "verify_token", "callee": "record_audit", "change_type": "added"}],
                  "semantic_summary": {"functional_changes": ["Added strict token validation"], "structural_changes": ["Renamed legacy.py to compat.py"], "dependency_changes": ["Added audit module"], "compatibility_risks": ["Signature changed"], "narrative": "Auth strengthened in v2.", "llm_generated": false},
                  "impact_analysis": {"source_id": "%s", "from_revision_id": "rev-v1", "to_revision_id": "rev-v2", "changed_symbols": ["verify_token"], "direct_callers": [{"caller": "handle_request", "callee": "verify_token", "direction": "caller", "depth": 1, "path": "app/service.py", "line_start": 10, "line_end": 18, "evidence_id": "ev-caller"}], "affected_modules": ["app/service.py"], "added_dependencies": ["record_audit"], "removed_dependencies": ["legacy_check"], "summary": "1 caller affected", "evidence_ids": ["ev-caller"]},
                  "evidence_ids": ["ev-old", "ev-new", "ev-caller"]
                }
                """.formatted(kwSourceId, v1Sha, v2Sha, kwSourceId)));

        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/diff")
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fromRevisionId\":\"rev-v1\",\"toRevisionId\":\"rev-v2\",\"detailLevel\":\"full\",\"includeImpact\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filesAdded").value(1))
                .andExpect(jsonPath("$.filesRenamed").value(1))
                .andExpect(jsonPath("$.fileDiffs[0].path").value("app/auth.py"))
                .andExpect(jsonPath("$.textHunks[0].newCount").value(5))
                .andExpect(jsonPath("$.codeChanges[0].symbolName").value("verify_token"))
                .andExpect(jsonPath("$.callChanges[0].callee").value("record_audit"))
                .andExpect(jsonPath("$.semanticSummary.narrative").value("Auth strengthened in v2."))
                .andExpect(jsonPath("$.impactAnalysis.affectedModules[0]").value("app/service.py"))
                .andExpect(jsonPath("$.impactAnalysis.directCallers[0].caller").value("handle_request"));

        // 6. Test Outline, Context Read, Grep, and Call Graph proxies
        when(kwClient.getOutline(eq(teamSpaceId.toString()), eq(kwSourceId), eq("app/auth.py"), isNull(), eq(3), eq(80)))
                .thenReturn(objectMapper.readTree("""
                        {"total_documents":1,"documents":[{"source_id":"%s","source_name":"Auth Service Repo","source_kind":"python_repo","document_id":"doc-1","relative_path":"app/auth.py","line_count":40,"entries":[{"structure_id":"s1","kind":"function","title":"verify_token","level":1,"qualname":"verify_token","line_start":1,"line_end":15,"evidence_id":"ev-1"}]}]}
                        """.formatted(kwSourceId)));
        mockMvc.perform(get("/api/v1/resources/" + gitResId + "/outline?path=app/auth.py")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalDocuments").value(1))
                .andExpect(jsonPath("$.documents[0].entries[0].title").value("verify_token"));

        when(kwClient.readContext(anyMap())).thenReturn(objectMapper.readTree("""
                {"mode":"range","source_id":"%s","source_name":"Auth Service Repo","relative_path":"app/auth.py","truncated":false,"passages":[{"source_id":"%s","source_name":"Auth Service Repo","relative_path":"app/auth.py","is_parent":false,"locator":{"line_start":1,"line_end":10},"text":"def verify_token(): pass"}]}
                """.formatted(kwSourceId, kwSourceId)));
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/context/read")
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"range\",\"path\":\"app/auth.py\",\"lineStart\":1,\"lineEnd\":10}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mode").value("range"))
                .andExpect(jsonPath("$.passages[0].text").value("def verify_token(): pass"));

        when(kwClient.grepText(anyMap())).thenReturn(objectMapper.readTree("""
                {"pattern":"HTTP_422","regex":false,"case_sensitive":true,"total_matches":1,"truncated":false,"matches":[{"source_id":"%s","source_name":"Auth Service Repo","document_id":"doc-1","relative_path":"app/auth.py","line_number":7,"column_start":1,"column_end":9,"line_text":"HTTP_422 = 422","context_before":[],"context_after":[],"evidence_id":"ev-g1","locator":{"line_start":7,"line_end":7}}]}
                """.formatted(kwSourceId)));
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/grep")
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pattern\":\"HTTP_422\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalMatches").value(1))
                .andExpect(jsonPath("$.matches[0].lineNumber").value(7));

        when(kwClient.traceCallGraph(eq(teamSpaceId.toString()), eq(kwSourceId), eq("verify_token"), isNull(), eq("both"), eq(2)))
                .thenReturn(objectMapper.readTree("""
                        {"symbol":"verify_token","resolved_symbols":["app.auth.verify_token"],"source_id":"%s","direction":"both","max_depth":2,"callers":[{"caller":"handle_request","callee":"verify_token","direction":"caller","depth":1,"path":"app/service.py","line_start":12,"line_end":12,"evidence_id":"ev-c1"}],"callees":[{"caller":"verify_token","callee":"record_audit","direction":"callee","depth":1,"path":"app/auth.py","line_start":14,"line_end":14,"evidence_id":"ev-c2"}],"affected_modules":["app/service.py"],"evidence_ids":["ev-c1","ev-c2"]}
                        """.formatted(kwSourceId)));
        mockMvc.perform(get("/api/v1/resources/" + gitResId + "/call-graph?symbol=verify_token")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.callers[0].caller").value("handle_request"))
                .andExpect(jsonPath("$.callees[0].callee").value("record_audit"));

        // Outsider IDOR checks across all remaining inspection endpoints
        clearInvocations(kwClient);
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/diff")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/resources/" + gitResId + "/outline")
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/context/read")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"range\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/v1/resources/" + gitResId + "/grep")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pattern\":\"x\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/resources/" + gitResId + "/call-graph?symbol=verify_token")
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        verifyNoInteractions(kwClient);
    }

    @Test
    void refreshReconcilesTheCurrentKwJobAndPreservesTheLastSuccessfulCommit() throws Exception {
        String owner = "oidc|kw-async-refresh-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(owner);
        UUID kbId = createKnowledgeBase(owner, spaceId, "Async refresh");
        MvcResult registered = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"type":"GIT_REPOSITORY","displayName":"Async repo",
                                 "source":{"repositoryUrl":"https://github.com/acme/async",
                                           "refKind":"branch","refName":"main"}}
                                """))
                .andExpect(status().isCreated()).andReturn();
        UUID resourceId = UUID.fromString(objectMapper.readTree(registered.getResponse().getContentAsString())
                .path("id").asText());
        String resourcePath = "/api/v1/resources/" + resourceId;
        String sourceId = "aaaaaaaa-2222-4222-8222-222222222222";
        when(kwClient.isConfigured()).thenReturn(true);
        when(kwClient.listSources(spaceId.toString(), "github")).thenReturn(List.of());
        when(kwClient.registerGitHubSource(anyMap())).thenReturn(objectMapper.readTree("""
                {"source":{"id":"%s"},"sync":{"commit_sha":"original"},"job":{"state":"succeeded"}}
                """.formatted(sourceId)));
        mockMvc.perform(post(resourcePath + "/refresh").header("X-Dev-User-Subject", owner))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.syncStatus").value("SYNCED"));

        when(kwClient.refreshSource(eq(sourceId), anyMap())).thenReturn(
                objectMapper.readTree("""
                        {"commit_sha":"older","job":{"job_id":"old-job","state":"queued"}}
                        """),
                objectMapper.readTree("""
                        {"commit_sha":"newer","job":{"job_id":"new-job","state":"running"}}
                        """),
                objectMapper.readTree("""
                        {"commit_sha":"failed","job":{"job_id":"failed-job","state":"running"}}
                        """));
        mockMvc.perform(post(resourcePath + "/refresh").header("X-Dev-User-Subject", owner))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.syncStatus").value("SYNC_PENDING"));
        mockMvc.perform(post(resourcePath + "/refresh").header("X-Dev-User-Subject", owner))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.jobId").value("new-job"));

        resourceSyncStateService.completeKwJob(resourceId, "old-job", true);
        when(kwClient.getJob(eq("new-job"), any()))
                .thenThrow(new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "temporary failure"))
                .thenReturn(objectMapper.readTree("{\"state\":\"succeeded\"}"));
        refreshReconciler.reconcile();
        mockMvc.perform(get(resourcePath).header("X-Dev-User-Subject", owner))
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.sourceMetadata.latestCommitSha").value("original"));

        refreshReconciler.reconcile();
        mockMvc.perform(get(resourcePath).header("X-Dev-User-Subject", owner))
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNCED"))
                .andExpect(jsonPath("$.sourceMetadata.latestCommitSha").value("newer"));

        mockMvc.perform(post(resourcePath + "/refresh").header("X-Dev-User-Subject", owner))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.jobId").value("failed-job"));
        when(kwClient.getJob(eq("failed-job"), any())).thenReturn(objectMapper.readTree("{\"state\":\"failed\"}"));
        refreshReconciler.reconcile();
        mockMvc.perform(get(resourcePath).header("X-Dev-User-Subject", owner))
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_FAILED"))
                .andExpect(jsonPath("$.sourceMetadata.latestCommitSha").value("newer"));
    }

    @Test
    void persists13ToolTracesDualVersionCitationsCatalogAnswersAndInboundResourceSyncEvents() throws Exception {
        String ownerSub = "oidc|kw-trace-owner-" + UUID.randomUUID();
        UUID spaceId = getPersonalSpaceId(ownerSub);
        UUID kbId = createKnowledgeBase(ownerSub, spaceId, "Trace & Sync KB");

        MvcResult regRes = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "type", "GIT_REPOSITORY",
                                "displayName", "Core Engine",
                                "source", Map.of("repositoryUrl", "https://github.com/acme/core-engine", "refKind", "branch", "refName", "main")
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        UUID gitResId = UUID.fromString(objectMapper.readTree(regRes.getResponse().getContentAsString()).path("id").asText());

        // 1. Inbound RESOURCE_SYNCED event updates resource kwSourceId + commitSha + agentSyncStatus=SYNCED
        String syncedKwSourceId = "bbbbbbbb-2222-4222-8222-222222222222";
        String syncedSha = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        InboundAgentMessage syncEvent = InboundAgentMessage.resourceSyncEvent(
                "kw-evt:sync-" + gitResId,
                InboundAgentMessage.Kind.RESOURCE_SYNCED,
                "trc-sync-1",
                gitResId,
                spaceId,
                syncedKwSourceId,
                syncedSha,
                "rev-1",
                null,
                null,
                false,
                Instant.now()
        );
        assertThat(agentEventConsumer.onMessage(syncEvent, 1)).isEqualTo(InboundDisposition.PROCESSED);
        assertThat(agentEventConsumer.onMessage(syncEvent, 2)).isEqualTo(InboundDisposition.DUPLICATE_IGNORED);

        mockMvc.perform(get("/api/v1/resources/" + gitResId).header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNCED"))
                .andExpect(jsonPath("$.sourceMetadata.kwSourceId").value(syncedKwSourceId))
                .andExpect(jsonPath("$.sourceMetadata.latestCommitSha").value(syncedSha));

        // 2. Submit task and deliver KW COMPLETED event with 13-tool traces & dual-version citations
        MvcResult taskRes = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "INVESTIGATION",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "分析最近两个版本的架构变化和影响范围")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID taskId = UUID.fromString(objectMapper.readTree(taskRes.getResponse().getContentAsString()).path("id").asText());
        UUID outboxId = outboxService.findByAggregate("TASK", taskId).get(0).getId();

        taskLifecycleService.recordBrokerPublishConfirmation(taskId, outboxId, "broker-confirm-" + taskId, Instant.now());
        agentEventConsumer.onMessage(new InboundAgentMessage(
                "kw-run-" + taskId, taskId, InboundAgentMessage.Kind.RUNNING, "trc-1", null, null, null, false, Instant.now()
        ), 1);

        TaskResultDraft draft = new TaskResultDraft(
                UUID.randomUUID(),
                ResultType.ANSWER_SUMMARY,
                "KnowledgeWeaver Investigation",
                "v2 新增了 strict 参数，影响了 app/service.py 的 handle_request。",
                ResultStatusDetail.ANSWERED,
                List.of(),
                List.of(
                        new ResultReferenceDraft(
                                UUID.randomUUID(),
                                ReferenceType.EVIDENCE_SUMMARY,
                                kbId,
                                gitResId,
                                null,
                                "Core Engine",
                                "def verify_token(token):",
                                "app/auth.py#L1-L5@aaaaaaa",
                                "kw:evidence:gen2:ev-hist",
                                true,
                                true,
                                "rev-v1",
                                syncedSha
                        ),
                        new ResultReferenceDraft(
                                UUID.randomUUID(),
                                ReferenceType.EVIDENCE_SUMMARY,
                                kbId,
                                gitResId,
                                null,
                                "Core Engine",
                                "def verify_token(token, strict=True):",
                                "app/auth.py#L1-L8",
                                "kw:evidence:gen2:ev-curr",
                                true,
                                false,
                                "rev-v2",
                                "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
                        )
                ),
                null,
                ExecutionMode.KNOWLEDGEWEAVER,
                false,
                "kw-external-v1",
                Instant.now(),
                List.of(
                        new ToolTraceItem(1, 1, "list_sources", Map.of(), 1, List.of(), 0, 20L, null, null),
                        new ToolTraceItem(2, 1, "list_source_revisions", Map.of("source_id", syncedKwSourceId), 2, List.of(), 0, 35L, null, null),
                        new ToolTraceItem(3, 2, "diff_versions", Map.of("source_id", syncedKwSourceId, "detail_level", "full"), 3, List.of("ev-hist", "ev-curr"), 2, 160L, null, null),
                        new ToolTraceItem(4, 2, "trace_call_graph", Map.of("symbol", "verify_token", "direction", "both"), 2, List.of("ev-call"), 1, 75L, null, null)
                ),
                new IntentTraceItem(
                        "VERSION_EVOLUTION",
                        List.of("RELATION_ANALYSIS"),
                        List.of("verify_token"),
                        "对比最近两个版本的变化并分析调用影响",
                        "对比 verify_token 最近两个版本的变化并分析调用影响",
                        false,
                        true,
                        "HIGH",
                        "DEEP",
                        "INVESTIGATION",
                        false,
                        false,
                        List.of("list_source_revisions", "diff_versions", "trace_call_graph"),
                        List.of("list_sources", "list_source_revisions", "diff_versions", "trace_call_graph"),
                        false,
                        null,
                        145L,
                        260,
                        88,
                        "qwen-plus",
                        new IntentTraceItem.IntentBudgetItem(12, 12, 16, 96000)
                )
        );
        assertThat(agentEventConsumer.onMessage(new InboundAgentMessage(
                "kw-done-" + taskId, taskId, InboundAgentMessage.Kind.COMPLETED, "trc-1", draft, null, null, false, Instant.now()
        ), 1)).isEqualTo(InboundDisposition.PROCESSED);

        // Verify GET /api/v1/tasks/{taskId} and /result return persisted toolTraces, intentTrace & dual-version citations
        mockMvc.perform(get("/api/v1/tasks/" + taskId).header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SUCCEEDED"))
                .andExpect(jsonPath("$.result.toolTraces.length()").value(4))
                .andExpect(jsonPath("$.result.toolTraces[2].toolName").value("diff_versions"))
                .andExpect(jsonPath("$.result.toolTraces[3].toolName").value("trace_call_graph"))
                .andExpect(jsonPath("$.result.intentTrace.primaryIntent").value("VERSION_EVOLUTION"))
                .andExpect(jsonPath("$.result.intentTrace.secondaryIntents[0]").value("RELATION_ANALYSIS"))
                .andExpect(jsonPath("$.result.intentTrace.executionTier").value("DEEP"))
                .andExpect(jsonPath("$.result.intentTrace.taskMode").value("INVESTIGATION"))
                .andExpect(jsonPath("$.result.intentTrace.budget.maxToolCalls").value(12))
                .andExpect(jsonPath("$.result.references[0].isHistorical").value(true))
                .andExpect(jsonPath("$.result.references[0].sourceRevisionId").value("rev-v1"))
                .andExpect(jsonPath("$.result.references[0].commitSha").value(syncedSha))
                .andExpect(jsonPath("$.result.references[0].resourceVersionId").isEmpty())
                .andExpect(jsonPath("$.result.references[1].isHistorical").value(false));

        mockMvc.perform(get("/api/v1/tasks/" + taskId + "/result").header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.toolTraces.length()").value(4))
                .andExpect(jsonPath("$.intentTrace.primaryIntent").value("VERSION_EVOLUTION"))
                .andExpect(jsonPath("$.intentTrace.actualTools[2]").value("diff_versions"))
                .andExpect(jsonPath("$.references[0].isHistorical").value(true))
                .andExpect(jsonPath("$.contractStatus").value("CONFIRMED_BOTH"))
                .andExpect(jsonPath("$.agentContractVersion").value("kw-external-v1"));

        // 3. Catalog-only ANSWERED task with empty references persists cleanly
        MvcResult catTaskRes = mockMvc.perform(post("/api/v1/tasks")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "operation", "QNA",
                                "spaceId", spaceId.toString(),
                                "knowledgeBaseIds", List.of(kbId.toString()),
                                "input", Map.of("question", "知识库里有哪些源码仓库？")
                        ))))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID catTaskId = UUID.fromString(objectMapper.readTree(catTaskRes.getResponse().getContentAsString()).path("id").asText());
        UUID catOutboxId = outboxService.findByAggregate("TASK", catTaskId).get(0).getId();
        taskLifecycleService.recordBrokerPublishConfirmation(catTaskId, catOutboxId, "broker-confirm-" + catTaskId, Instant.now());
        agentEventConsumer.onMessage(new InboundAgentMessage(
                "kw-run-" + catTaskId, catTaskId, InboundAgentMessage.Kind.RUNNING, "trc-cat", null, null, null, false, Instant.now()
        ), 1);
        TaskResultDraft catDraft = new TaskResultDraft(
                UUID.randomUUID(),
                ResultType.ANSWER_SUMMARY,
                "KnowledgeWeaver Investigation",
                "当前知识库包含 1 个代码仓库：Core Engine。",
                ResultStatusDetail.ANSWERED,
                List.of(),
                List.of(),
                null,
                ExecutionMode.KNOWLEDGEWEAVER,
                false,
                "kw-external-v1",
                Instant.now(),
                List.of(new ToolTraceItem(1, 1, "list_sources", Map.of(), 1, List.of(), 0, 15L, null, null))
        );
        assertThat(agentEventConsumer.onMessage(new InboundAgentMessage(
                "kw-done-" + catTaskId, catTaskId, InboundAgentMessage.Kind.COMPLETED, "trc-cat", catDraft, null, null, false, Instant.now()
        ), 1)).isEqualTo(InboundDisposition.PROCESSED);

        mockMvc.perform(get("/api/v1/tasks/" + catTaskId + "/result").header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.statusDetail").value("ANSWERED"))
                .andExpect(jsonPath("$.storageRef").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.references").isEmpty())
                .andExpect(jsonPath("$.toolTraces[0].toolName").value("list_sources"))
                .andExpect(jsonPath("$.intentTrace").doesNotExist());
    }

    @Test
    void attachExternalSourceIdDoesNotPrematurelyPromoteSyncPendingToSynced() throws Exception {
        String ownerSub = "evo-pending-" + UUID.randomUUID().toString().substring(0, 8);
        provisionUser(ownerSub);
        UUID spaceId = createTeamSpace(ownerSub);
        UUID kbId = createKnowledgeBase(ownerSub, spaceId, "Pending Guard KB");

        MvcResult regRes = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "type": "GIT_REPOSITORY",
                                  "displayName": "Pending Repo",
                                  "source": {
                                    "repositoryUrl": "https://github.com/example/pending-repo",
                                    "refKind": "branch",
                                    "refName": "main"
                                  }
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();
        UUID resId = UUID.fromString(objectMapper.readTree(regRes.getResponse().getContentAsString()).path("id").asText());

        ResourceEntity entity = resourceRepository.findById(resId).orElseThrow();
        entity.markSyncPending(null, "branch", "main", Instant.now());
        resourceRepository.saveAndFlush(entity);

        entity.attachExternalSourceId("kw-pending-src-1", Instant.now());
        resourceRepository.saveAndFlush(entity);

        ResourceEntity reloaded = resourceRepository.findById(resId).orElseThrow();
        assertThat(reloaded.getExternalSourceId()).isEqualTo("kw-pending-src-1");
        assertThat(reloaded.getAgentSyncStatus()).isEqualTo(AgentSyncStatus.SYNC_PENDING);
    }

    private UUID provisionUser(String subject) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", subject))
                .andExpect(status().isOk())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString())
                .path("user").path("id").asText());
    }

    private UUID getPersonalSpaceId(String subject) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", subject))
                .andExpect(status().isOk())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString())
                .path("personalSpaceId").asText());
    }

    private UUID createTeamSpace(String ownerSub) throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        MvcResult orgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"KW Evo Org\",\"slug\":\"kw-evo-" + suffix + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String orgId = objectMapper.readTree(orgRes.getResponse().getContentAsString()).path("id").asText();

        MvcResult spaceRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"KW Evo Space\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(spaceRes.getResponse().getContentAsString()).path("id").asText());
    }

    private void addMember(String ownerSub, UUID spaceId, UUID userId, SpaceRole role) throws Exception {
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + userId + "\",\"role\":\"" + role.name() + "\"}"))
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
}
