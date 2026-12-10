package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.space.SpaceAuthorizationService;
import com.knowsphere.space.SpaceRole;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SpaceAuthorizationAndIdempotencyTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private SpaceAuthorizationService spaceAuthorizationService;

    @Test
    void concurrentMeCallsInitializeSinglePersonalSpaceSafely() throws Exception {
        String subject = "oidc|concurrent-me-" + UUID.randomUUID();
        int threads = 8;
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);

        try {
            List<Callable<String>> tasks = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                tasks.add(() -> {
                    ready.countDown();
                    start.await();
                    MvcResult res = mockMvc.perform(get("/api/v1/me")
                                    .header("X-Dev-User-Subject", subject)
                                    .header("X-Dev-User-Name", "Concurrent User"))
                            .andExpect(status().isOk())
                            .andReturn();
                    JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
                    return json.path("user").path("id").asText() + ":" + json.path("personalSpaceId").asText();
                });
            }

            List<Future<String>> futures = new ArrayList<>();
            for (Callable<String> task : tasks) {
                futures.add(pool.submit(task));
            }
            ready.await();
            start.countDown();

            List<String> results = new ArrayList<>();
            for (Future<String> future : futures) {
                results.add(future.get());
            }

            assertThat(results).hasSize(threads);
            assertThat(results.stream().distinct().count()).isEqualTo(1);

            UUID userId = UUID.fromString(results.get(0).split(":")[0]);
            Integer userCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM users WHERE external_subject = ?",
                    Integer.class,
                    subject
            );
            Integer personalSpaceCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM spaces WHERE owner_user_id = ? AND type = 'PERSONAL'",
                    Integer.class,
                    userId
            );
            assertThat(userCount).isEqualTo(1);
            assertThat(personalSpaceCount).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void spaceTypeAndOrganizationConsistencyAndPersonalSpaceUniqueness() throws Exception {
        String ownerSub = "oidc|type-owner-" + UUID.randomUUID();
        String outsiderSub = "oidc|type-outsider-" + UUID.randomUUID();
        UUID ownerId = provisionUserViaMe(outsiderSub);
        assertThat(ownerId).isNotNull();

        // Fresh user creates personal space via POST /api/v1/spaces
        String personalUserSub = "oidc|personal-post-" + UUID.randomUUID();
        MvcResult orgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Org Alpha\",\"slug\":\"org-alpha-" + shortUuid() + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String orgId = objectMapper.readTree(orgRes.getResponse().getContentAsString()).path("id").asText();

        // PERSONAL space with organizationId != null -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", personalUserSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Invalid Personal\",\"type\":\"PERSONAL\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // TEAM space with organizationId == null -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", personalUserSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Invalid Team\",\"type\":\"TEAM\",\"organizationId\":null}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // TEAM space in outsider's invisible org -> 404 NOT_FOUND (no existence leak)
        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Unauthorized Team\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        // Valid PERSONAL creation via POST /spaces + idempotent replay + second distinct POST conflict
        MvcResult personalRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", personalUserSub)
                        .header("Idempotency-Key", "idem-personal-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"My Private Space\",\"type\":\"PERSONAL\",\"organizationId\":null}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.type").value("PERSONAL"))
                .andReturn();
        JsonNode personalJson = objectMapper.readTree(personalRes.getResponse().getContentAsString());
        assertThat(personalJson.has("organizationId")).isTrue();
        assertThat(personalJson.get("organizationId").isNull()).isTrue();
        String personalSpaceId = personalJson.path("id").asText();

        // Replay with same Idempotency-Key returns same space
        MvcResult personalReplay = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", personalUserSub)
                        .header("Idempotency-Key", "idem-personal-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"My Private Space\",\"type\":\"PERSONAL\",\"organizationId\":null}"))
                .andExpect(status().isCreated())
                .andReturn();
        assertThat(objectMapper.readTree(personalReplay.getResponse().getContentAsString()).path("id").asText())
                .isEqualTo(personalSpaceId);

        // Second distinct POST PERSONAL returns 409 CONFLICT
        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", personalUserSub)
                        .header("Idempotency-Key", "idem-personal-2")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Second Personal\",\"type\":\"PERSONAL\",\"organizationId\":null}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"));

        // Cannot add members to PERSONAL space -> 422 INVALID_STATE
        mockMvc.perform(post("/api/v1/spaces/" + personalSpaceId + "/members")
                        .header("X-Dev-User-Subject", personalUserSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + ownerId + "\",\"role\":\"VIEWER\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        // Archived organization cannot create new TEAM spaces -> 422 INVALID_STATE
        jdbcTemplate.update("UPDATE organizations SET status = 'ARCHIVED' WHERE id = ?", UUID.fromString(orgId));
        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Archived Org Team\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));
    }

    @Test
    void rolePermissionMatrixCrossSpaceIdorAndLastOwnerProtection() throws Exception {
        String ownerSub = "oidc|mat-owner-" + UUID.randomUUID();
        String adminSub = "oidc|mat-admin-" + UUID.randomUUID();
        String editorSub = "oidc|mat-editor-" + UUID.randomUUID();
        String contribSub = "oidc|mat-contrib-" + UUID.randomUUID();
        String viewerSub = "oidc|mat-viewer-" + UUID.randomUUID();
        String outsiderSub = "oidc|mat-outsider-" + UUID.randomUUID();
        String secondOwnerSub = "oidc|mat-owner2-" + UUID.randomUUID();

        UUID ownerId = provisionUserViaMe(ownerSub);
        UUID adminId = provisionUserViaMe(adminSub);
        UUID editorId = provisionUserViaMe(editorSub);
        UUID contribId = provisionUserViaMe(contribSub);
        UUID viewerId = provisionUserViaMe(viewerSub);
        UUID outsiderId = provisionUserViaMe(outsiderSub);
        UUID secondOwnerId = provisionUserViaMe(secondOwnerSub);

        MvcResult orgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Matrix Org\",\"slug\":\"matrix-org-" + shortUuid() + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String orgId = objectMapper.readTree(orgRes.getResponse().getContentAsString()).path("id").asText();

        MvcResult spaceRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Matrix Space\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID spaceId = UUID.fromString(objectMapper.readTree(spaceRes.getResponse().getContentAsString()).path("id").asText());

        // Add ADMIN, EDITOR, CONTRIBUTOR, VIEWER
        addMember(ownerSub, spaceId, adminId, SpaceRole.ADMIN);
        addMember(ownerSub, spaceId, editorId, SpaceRole.EDITOR);
        addMember(ownerSub, spaceId, contribId, SpaceRole.CONTRIBUTOR);
        addMember(ownerSub, spaceId, viewerId, SpaceRole.VIEWER);

        // Verify all 5 roles can GET /spaces/{id} and GET /spaces/{id}/members
        for (Map.Entry<String, SpaceRole> entry : Map.of(
                ownerSub, SpaceRole.OWNER,
                adminSub, SpaceRole.ADMIN,
                editorSub, SpaceRole.EDITOR,
                contribSub, SpaceRole.CONTRIBUTOR,
                viewerSub, SpaceRole.VIEWER
        ).entrySet()) {
            mockMvc.perform(get("/api/v1/spaces/" + spaceId).header("X-Dev-User-Subject", entry.getKey()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.role").value(entry.getValue().name()));
            mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/members").header("X-Dev-User-Subject", entry.getKey()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.total").value(5));
        }

        // Verify SpaceAuthorizationService permission matrix for B03/B05 readiness
        assertThat(spaceAuthorizationService.requireMember(spaceId, viewerId).role()).isEqualTo(SpaceRole.VIEWER);
        assertThatThrownBy(() -> spaceAuthorizationService.requireWriteAccess(spaceId, viewerId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(spaceAuthorizationService.requireWriteAccess(spaceId, contribId).role()).isEqualTo(SpaceRole.CONTRIBUTOR);
        assertThatThrownBy(() -> spaceAuthorizationService.requireManageKnowledgeBases(spaceId, contribId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(spaceAuthorizationService.requireManageKnowledgeBases(spaceId, editorId).role()).isEqualTo(SpaceRole.EDITOR);
        assertThatThrownBy(() -> spaceAuthorizationService.requireManageMembers(spaceId, editorId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(spaceAuthorizationService.requireManageMembers(spaceId, adminId).role()).isEqualTo(SpaceRole.ADMIN);

        // EDITOR / CONTRIBUTOR / VIEWER cannot add or patch members -> 403 FORBIDDEN
        for (String sub : List.of(editorSub, contribSub, viewerSub)) {
            mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                            .header("X-Dev-User-Subject", sub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"userId\":\"" + outsiderId + "\",\"role\":\"VIEWER\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

            mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + viewerId)
                            .header("X-Dev-User-Subject", sub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"role\":\"EDITOR\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        }

        // VIEWER in a space of org cannot create a new TEAM space in that org -> 403 FORBIDDEN
        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Viewer Hijack\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        // ADMIN cannot grant OWNER or modify existing OWNER -> 403 FORBIDDEN
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", adminSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + secondOwnerId + "\",\"role\":\"OWNER\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + ownerId)
                        .header("X-Dev-User-Subject", adminSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"VIEWER\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        // ADMIN CAN add VIEWER and patch non-OWNER
        addMember(adminSub, spaceId, outsiderId, SpaceRole.VIEWER);
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + outsiderId)
                        .header("X-Dev-User-Subject", adminSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"REMOVED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REMOVED"));

        // Cross-space IDOR: outsider/removed member gets 404 NOT_FOUND on space, members, org, org spaces
        mockMvc.perform(get("/api/v1/spaces/" + spaceId).header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));
        mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/members").header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + outsiderId + "\",\"role\":\"OWNER\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + viewerId)
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"OWNER\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/organizations/" + orgId).header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/organizations/" + orgId + "/spaces").header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());

        // Re-adding a REMOVED member reactivates them -> 201 ACTIVE
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + outsiderId + "\",\"role\":\"EDITOR\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.role").value("EDITOR"));

        // Last OWNER protection: cannot demote or remove the sole OWNER -> 422 INVALID_STATE
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + ownerId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + ownerId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"REMOVED\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        // Once OWNER adds a second OWNER, first OWNER CAN demote themselves
        addMember(ownerSub, spaceId, secondOwnerId, SpaceRole.OWNER);
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + ownerId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("ADMIN"));

        // Re-promote first owner and test concurrent self-demotion: exactly 1 succeeds (200), 1 fails (422)
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + ownerId)
                        .header("X-Dev-User-Subject", secondOwnerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"OWNER\"}"))
                .andExpect(status().isOk());

        CountDownLatch ownerReady = new CountDownLatch(2);
        CountDownLatch ownerGo = new CountDownLatch(1);
        ExecutorService ownerPool = Executors.newFixedThreadPool(2);
        try {
            Future<Integer> demote1 = ownerPool.submit(() -> {
                ownerReady.countDown();
                ownerGo.await();
                return mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + ownerId)
                                .header("X-Dev-User-Subject", ownerSub)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"role\":\"ADMIN\"}"))
                        .andReturn().getResponse().getStatus();
            });
            Future<Integer> demote2 = ownerPool.submit(() -> {
                ownerReady.countDown();
                ownerGo.await();
                return mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + secondOwnerId)
                                .header("X-Dev-User-Subject", secondOwnerSub)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"role\":\"ADMIN\"}"))
                        .andReturn().getResponse().getStatus();
            });
            ownerReady.await();
            ownerGo.countDown();
            List<Integer> statuses = List.of(demote1.get(), demote2.get());
            assertThat(statuses).containsExactlyInAnyOrder(200, 422);
        } finally {
            ownerPool.shutdownNow();
        }

        // Spoofed ownerUserId in JSON body is rejected by additionalProperties=false -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Spoof\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\",\"ownerUserId\":\"" + outsiderId + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"))
                .andExpect(jsonPath("$.error.details[0].field").value("ownerUserId"));

        // Disabled user is rejected with 401 UNAUTHENTICATED
        String disabledSub = "oidc|disabled-" + UUID.randomUUID();
        Timestamp now = Timestamp.from(Instant.now());
        jdbcTemplate.update(
                "INSERT INTO users (id, external_subject, display_name, email, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), disabledSub, "Disabled User", null, "DISABLED", now, now
        );
        mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", disabledSub))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
    }

    @Test
    void idempotencyReplayConflictAndConcurrencyAcrossEndpoints() throws Exception {
        String actorA = "oidc|idem-a-" + UUID.randomUUID();
        String actorB = "oidc|idem-b-" + UUID.randomUUID();
        UUID targetUserId = provisionUserViaMe(actorB);

        // Blank or oversized Idempotency-Key -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", "   ")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Bad Key\",\"slug\":\"bad-key-" + shortUuid() + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        String orgKey = "idem-org-replay-" + shortUuid();
        String slugA = "org-idem-a-" + shortUuid();
        String payloadA = "{\"name\":\"Idem Org A\",\"slug\":\"" + slugA + "\"}";

        // Concurrent duplicate POST /organizations with identical Idempotency-Key
        int threads = 4;
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<String> createdOrgIds = new ArrayList<>();
        try {
            List<Future<String>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    start.await();
                    MvcResult res = mockMvc.perform(post("/api/v1/organizations")
                                    .header("X-Dev-User-Subject", actorA)
                                    .header("Idempotency-Key", orgKey)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(payloadA))
                            .andExpect(status().isCreated())
                            .andReturn();
                    return objectMapper.readTree(res.getResponse().getContentAsString()).path("id").asText();
                }));
            }
            ready.await();
            start.countDown();
            for (Future<String> f : futures) {
                createdOrgIds.add(f.get());
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(createdOrgIds.stream().distinct().count()).isEqualTo(1);
        String orgId = createdOrgIds.get(0);

        // Same Idempotency-Key with DIFFERENT payload -> 409 CONFLICT (IDEMPOTENCY_PAYLOAD_CONFLICT)
        mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", orgKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Different Org Name\",\"slug\":\"" + slugA + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"))
                .andExpect(jsonPath("$.error.details[0].reason").value("DIGEST_MISMATCH"))
                .andExpect(jsonPath("$.error.details[0].code").value("IDEMPOTENCY_PAYLOAD_CONFLICT"));

        // Different actor using the SAME Idempotency-Key string -> succeeds independently
        String slugB = "org-idem-b-" + shortUuid();
        mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", actorB)
                        .header("Idempotency-Key", orgKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Idem Org B\",\"slug\":\"" + slugB + "\"}"))
                .andExpect(status().isCreated());

        // Space idempotency replay & conflict
        String spaceKey = "idem-spc-" + shortUuid();
        String spaceBody = "{\"name\":\"Idem Space\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}";
        MvcResult spc1 = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", spaceKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(spaceBody))
                .andExpect(status().isCreated())
                .andReturn();
        String spaceId = objectMapper.readTree(spc1.getResponse().getContentAsString()).path("id").asText();

        MvcResult spcReplay = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", spaceKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(spaceBody))
                .andExpect(status().isCreated())
                .andReturn();
        assertThat(objectMapper.readTree(spcReplay.getResponse().getContentAsString()).path("id").asText())
                .isEqualTo(spaceId);

        mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", spaceKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Tampered Space\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.details[0].code").value("IDEMPOTENCY_PAYLOAD_CONFLICT"));

        // Member add idempotency replay & conflict
        String memKey = "idem-mem-" + shortUuid();
        String memBody = "{\"userId\":\"" + targetUserId + "\",\"role\":\"EDITOR\"}";
        MvcResult mem1 = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", memKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(memBody))
                .andExpect(status().isCreated())
                .andReturn();
        String memId = objectMapper.readTree(mem1.getResponse().getContentAsString()).path("id").asText();

        MvcResult memReplay = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", memKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(memBody))
                .andExpect(status().isCreated())
                .andReturn();
        assertThat(objectMapper.readTree(memReplay.getResponse().getContentAsString()).path("id").asText())
                .isEqualTo(memId);

        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", actorA)
                        .header("Idempotency-Key", memKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + targetUserId + "\",\"role\":\"VIEWER\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.details[0].code").value("IDEMPOTENCY_PAYLOAD_CONFLICT"));
    }

    @Test
    void teamSpaceArchiveRestoreEnforcesRoleAndForbidsPersonalArchive() throws Exception {
        String ownerSub = "sub-arch-owner-" + shortUuid();
        String adminSub = "sub-arch-admin-" + shortUuid();
        String viewerSub = "sub-arch-viewer-" + shortUuid();
        String outsiderSub = "sub-arch-outsider-" + shortUuid();

        provisionUserViaMe(ownerSub);
        UUID adminId = provisionUserViaMe(adminSub);
        UUID viewerId = provisionUserViaMe(viewerSub);
        provisionUserViaMe(outsiderSub);

        MvcResult meRes = mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andReturn();
        String personalSpaceId = objectMapper.readTree(meRes.getResponse().getContentAsString())
                .path("personalSpaceId").asText();

        String orgSlug = "arch-org-" + shortUuid();
        MvcResult orgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Archive Org " + shortUuid() + "\",\"slug\":\"" + orgSlug + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String orgId = objectMapper.readTree(orgRes.getResponse().getContentAsString()).path("id").asText();

        MvcResult spaceRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Team Archive Space\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID teamSpaceId = UUID.fromString(
                objectMapper.readTree(spaceRes.getResponse().getContentAsString()).path("id").asText()
        );
        addMember(ownerSub, teamSpaceId, adminId, SpaceRole.ADMIN);
        addMember(ownerSub, teamSpaceId, viewerId, SpaceRole.VIEWER);

        // PERSONAL space cannot be archived -> 422 INVALID_STATE
        mockMvc.perform(patch("/api/v1/spaces/" + personalSpaceId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"))
                .andExpect(jsonPath("$.error.details[0].code").value("PERSONAL_SPACE_CANNOT_ARCHIVE"));

        // Empty PATCH body -> 400 INVALID_ARGUMENT
        mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // VIEWER cannot archive -> 403 FORBIDDEN; outsider -> 404 NOT_FOUND
        mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId)
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId)
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        // ADMIN can archive TEAM space
        mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId)
                        .header("X-Dev-User-Subject", adminSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ARCHIVED"))
                .andExpect(jsonPath("$.role").value("ADMIN"));

        // Archived space appears under status=ARCHIVED and not under status=ACTIVE
        mockMvc.perform(get("/api/v1/spaces")
                        .param("status", "ARCHIVED")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.id=='" + teamSpaceId + "')].status").value("ARCHIVED"));
        mockMvc.perform(get("/api/v1/spaces")
                        .param("status", "ACTIVE")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.id=='" + teamSpaceId + "')]").isEmpty());

        // OWNER can restore and rename TEAM space
        mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Restored Team Space\",\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Restored Team Space"))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.role").value("OWNER"));
    }

    private UUID provisionUserViaMe(String subject) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", subject)
                        .header("X-Dev-User-Name", "User " + subject.substring(Math.max(0, subject.length() - 6))))
                .andExpect(status().isOk())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString())
                .path("user").path("id").asText());
    }

    private void addMember(String actorSub, UUID spaceId, UUID userId, SpaceRole role) throws Exception {
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", actorSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + userId + "\",\"role\":\"" + role.name() + "\"}"))
                .andExpect(status().isCreated());
    }

    private String shortUuid() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
