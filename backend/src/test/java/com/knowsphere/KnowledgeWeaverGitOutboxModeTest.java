package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.resource.PublicWebPageFetcher;
import com.knowsphere.resource.ResourceSyncStateService;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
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
import org.springframework.transaction.support.TransactionSynchronizationManager;

@SpringBootTest(properties = {
        "knowsphere.agent.mode=knowledgeweaver",
        "knowsphere.knowledgeweaver.base-url="
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class KnowledgeWeaverGitOutboxModeTest {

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
    private org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @Autowired
    private ResourceSyncStateService resourceSyncStateService;

    @MockitoBean
    private PublicWebPageFetcher webPageFetcher;

    @Test
    void importsWebSnapshotDistinctFromBookmarksAndReimportsIntoSameResource() throws Exception {
        String sub = "oidc|web-import-user-" + UUID.randomUUID();
        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", sub)).andReturn().getResponse().getContentAsString())
                .path("personalSpaceId").asText());
        String kbId = objectMapper.readTree(mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Web Sources\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();
        String path = "/api/v1/knowledge-bases/" + kbId + "/resources";
        String url = "https://example.com/public-guide";
        AtomicBoolean fetchedInsideTransaction = new AtomicBoolean(false);
        AtomicInteger fetchCount = new AtomicInteger(0);
        when(webPageFetcher.fetch(url)).thenAnswer(invocation -> {
            if (TransactionSynchronizationManager.isActualTransactionActive()) {
                fetchedInsideTransaction.set(true);
            }
            int call = fetchCount.incrementAndGet();
            if (call == 1) {
                return new PublicWebPageFetcher.WebSnapshot("Guide", "<h1>Guide</h1><p>First paragraph.</p>"
                        .getBytes(StandardCharsets.UTF_8));
            }
            return new PublicWebPageFetcher.WebSnapshot("Guide", "<h1>Guide</h1><p>Revised paragraph.</p>"
                    .getBytes(StandardCharsets.UTF_8));
        });

        mockMvc.perform(post(path).header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("type", "WEB_PAGE", "displayName", "Bookmark",
                                "source", Map.of("url", url)))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.agentSyncStatus").value("NOT_APPLICABLE"))
                .andExpect(jsonPath("$.latestVersion").isEmpty());

        String payload = objectMapper.writeValueAsString(Map.of("url", url));
        String imported = mockMvc.perform(post(path + "/web-import").header("X-Dev-User-Subject", sub)
                        .header("Idempotency-Key", "web-import-test")
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.displayName").value("Guide"))
                .andExpect(jsonPath("$.sourceMetadata.registrationMode").value("KW_SYNCED"))
                .andExpect(jsonPath("$.sourceMetadata.url").value(url))
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.latestVersion.versionNo").value(1))
                .andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(objectMapper.readTree(imported).get("id").asText());
        mockMvc.perform(post(path + "/web-import").header("X-Dev-User-Subject", sub)
                        .header("Idempotency-Key", "web-import-test")
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.id").value(id.toString()));
        // Re-importing while still SYNC_PENDING fails fast with 409 without fetching the external URL again.
        mockMvc.perform(post(path + "/web-import").header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resourceId", id))))
                .andExpect(status().isConflict());
        verify(webPageFetcher, times(1)).fetch(url);
        assertThat(fetchedInsideTransaction.get()).isFalse();
        assertThat(outboxService.findByAggregate("RESOURCE", id))
                .extracting(OutboxMessageEntity::getLogicalType).containsExactly("RESOURCE_UPLOADED");

        resourceSyncStateService.recordInboundResourceSyncEvent("web-test-" + id, id, spaceId,
                true, "kw-web-source", null, null, null, Instant.now());
        mockMvc.perform(post(path + "/web-import").header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resourceId", id))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.latestVersion.versionNo").value(2));
        verify(webPageFetcher, times(2)).fetch(url);
        assertThat(fetchedInsideTransaction.get()).isFalse();
        mockMvc.perform(delete("/api/v1/resources/" + id).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk());
        assertThat(outboxService.findByAggregate("RESOURCE", id))
                .extracting(OutboxMessageEntity::getLogicalType)
                .containsExactly("RESOURCE_UPLOADED", "RESOURCE_UPLOADED", "RESOURCE_DELETED");
    }

    @Test
    void gitRepositoryRegistrationRefreshAndDeleteEmitOutboxCommandsInKnowledgeWeaverMode() throws Exception {
        String sub = "oidc|kw-outbox-user-" + UUID.randomUUID();
        MvcResult meRes = mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andReturn();
        UUID spaceId = UUID.fromString(objectMapper.readTree(meRes.getResponse().getContentAsString())
                .path("personalSpaceId").asText());

        MvcResult kbRes = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"KW Mode KB\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID kbId = UUID.fromString(objectMapper.readTree(kbRes.getResponse().getContentAsString())
                .path("id").asText());

        // 1. Register GIT_REPOSITORY -> KW_SYNCED + SYNC_PENDING + GIT_REPOSITORY_SYNC outbox message
        MvcResult regRes = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "type", "GIT_REPOSITORY",
                                "displayName", "Async GitHub Repo",
                                "source", Map.of(
                                        "repositoryUrl", "https://github.com/acme/async-repo",
                                        "refKind", "tag",
                                        "refName", "v2.0.0",
                                        "isPrivate", false
                                )
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.sourceMetadata.registrationMode").value("KW_SYNCED"))
                .andExpect(jsonPath("$.sourceMetadata.refKind").value("tag"))
                .andExpect(jsonPath("$.sourceMetadata.refName").value("v2.0.0"))
                .andReturn();
        UUID resId = UUID.fromString(objectMapper.readTree(regRes.getResponse().getContentAsString())
                .path("id").asText());

        List<OutboxMessageEntity> afterRegister = outboxService.findByAggregate("RESOURCE", resId);
        assertThat(afterRegister).hasSize(1);
        assertThat(afterRegister.get(0).getLogicalType()).isEqualTo("GIT_REPOSITORY_SYNC");
        JsonNode syncPayload = objectMapper.readTree(afterRegister.get(0).getOpaquePayloadJson());
        assertThat(syncPayload.path("repoUrl").asText()).isEqualTo("https://github.com/acme/async-repo");
        assertThat(syncPayload.path("refKind").asText()).isEqualTo("tag");
        assertThat(syncPayload.path("refName").asText()).isEqualTo("v2.0.0");
        assertThat(syncPayload.has("token")).isFalse();

        // 2. Refresh when HTTP baseUrl is blank falls back to async MQ GIT_REPOSITORY_REFRESH
        mockMvc.perform(post("/api/v1/resources/" + resId + "/refresh")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refKind\":\"branch\",\"refName\":\"release\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.syncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.jobState").value("queued"));

        // 3. Soft delete emits RESOURCE_DELETED even for GIT_REPOSITORY
        mockMvc.perform(delete("/api/v1/resources/" + resId)
                        .header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DELETED"));

        List<OutboxMessageEntity> allOutbox = outboxService.findByAggregate("RESOURCE", resId);
        assertThat(allOutbox).extracting(OutboxMessageEntity::getLogicalType)
                .containsExactlyInAnyOrder("GIT_REPOSITORY_SYNC", "GIT_REPOSITORY_REFRESH", "RESOURCE_DELETED");
    }

    @Test
    void knowledgeBaseResponseReportsSearchableIndexingFailedBookmarkAndArchivedCounts() throws Exception {
        String sub = "oidc|kb-readiness-user-" + UUID.randomUUID();
        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", sub)).andReturn().getResponse().getContentAsString())
                .path("personalSpaceId").asText());
        String kbId = objectMapper.readTree(mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Readiness KB\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();

        String resPath = "/api/v1/knowledge-bases/" + kbId + "/resources";
        when(webPageFetcher.fetch("https://example.com/ready")).thenReturn(
                new PublicWebPageFetcher.WebSnapshot("Ready Page", "<h1>Ready</h1><p>Body</p>".getBytes(StandardCharsets.UTF_8)));
        when(webPageFetcher.fetch("https://example.com/pending")).thenReturn(
                new PublicWebPageFetcher.WebSnapshot("Pending Page", "<h1>Pending</h1><p>Body</p>".getBytes(StandardCharsets.UTF_8)));
        when(webPageFetcher.fetch("https://example.com/failed")).thenReturn(
                new PublicWebPageFetcher.WebSnapshot("Failed Page", "<h1>Failed</h1><p>Body</p>".getBytes(StandardCharsets.UTF_8)));
        when(webPageFetcher.fetch("https://example.com/to-archive")).thenReturn(
                new PublicWebPageFetcher.WebSnapshot("Archive Page", "<h1>Archive</h1><p>Body</p>".getBytes(StandardCharsets.UTF_8)));

        // 1. Bookmark (NOT_APPLICABLE)
        mockMvc.perform(post(resPath).header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "type", "WEB_PAGE", "displayName", "Bookmark", "source", Map.of("url", "https://example.com/bm")))))
                .andExpect(status().isCreated());

        // 2. Synced searchable web page
        UUID readyId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("url", "https://example.com/ready"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());
        resourceSyncStateService.recordInboundResourceSyncEvent("evt-ready-" + readyId, readyId, spaceId,
                true, "kw-ready", null, null, null, Instant.now());

        // 3. Indexing (SYNC_PENDING) web page
        mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("url", "https://example.com/pending"))))
                .andExpect(status().isCreated());

        // 4. Failed (SYNC_FAILED) web page
        UUID failedId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("url", "https://example.com/failed"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());
        resourceSyncStateService.recordInboundResourceSyncEvent("evt-failed-" + failedId, failedId, spaceId,
                false, "kw-failed", null, null, "Parse failed", Instant.now());

        // 5. Synced then ARCHIVED web page
        UUID archiveId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("url", "https://example.com/to-archive"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());
        resourceSyncStateService.recordInboundResourceSyncEvent("evt-arch-" + archiveId, archiveId, spaceId,
                true, "kw-arch", null, null, null, Instant.now());
        mockMvc.perform(patch("/api/v1/resources/" + archiveId).header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk());

        // Verify list & get KB report exact readiness breakdown
        mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/knowledge-bases").header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].resourceCount").value(5))
                .andExpect(jsonPath("$.items[0].searchableResourceCount").value(1))
                .andExpect(jsonPath("$.items[0].indexingResourceCount").value(1))
                .andExpect(jsonPath("$.items[0].failedResourceCount").value(1))
                .andExpect(jsonPath("$.items[0].bookmarkResourceCount").value(1))
                .andExpect(jsonPath("$.items[0].archivedResourceCount").value(1));

        // Restore archived resource -> searchable increases from 1 to 2 and archived drops to 0
        mockMvc.perform(patch("/api/v1/resources/" + archiveId).header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"STORED\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resourceCount").value(5))
                .andExpect(jsonPath("$.searchableResourceCount").value(2))
                .andExpect(jsonPath("$.archivedResourceCount").value(0));
    }

    @Test
    void webReimportKeepsPreviousVersionSearchableAcrossUpdatingFetchFailureIndexFailureAndRetrySuccess()
            throws Exception {
        String sub = "oidc|web-reimport-lifecycle-" + UUID.randomUUID();
        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", sub)).andReturn().getResponse().getContentAsString())
                .path("personalSpaceId").asText());
        String kbId = objectMapper.readTree(mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Web Reimport KB\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();

        String webUrl = "https://example.com/lifecycle-doc";
        String resPath = "/api/v1/knowledge-bases/" + kbId + "/resources";
        when(webPageFetcher.fetch(webUrl)).thenReturn(
                new PublicWebPageFetcher.WebSnapshot("Lifecycle Doc", "<h1>Version 1</h1><p>Alpha</p>".getBytes(StandardCharsets.UTF_8)));

        // 1. Initial import + KW sync success -> v1 searchable
        UUID resourceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("url", webUrl, "displayName", "Lifecycle Doc"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());
        resourceSyncStateService.recordInboundResourceSyncEvent(
                "evt-web-v1-" + resourceId, resourceId, spaceId, true, "kw-web-1", null, null, null, Instant.now());

        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.searchableResourceCount").value(1))
                .andExpect(jsonPath("$.failedResourceCount").value(0));

        // 2. Fetch failure on re-import -> persists SYNC_FAILED + lastSyncError, preserves v1 & lastSyncedAt & searchable=1
        org.mockito.Mockito.doThrow(
                com.knowsphere.shared.ApiException.invalidState("抓取网页失败：上游返回 503"))
                .when(webPageFetcher).fetch(webUrl);
        mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resourceId", resourceId.toString()))))
                .andExpect(status().isUnprocessableEntity());

        mockMvc.perform(get("/api/v1/resources/" + resourceId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_FAILED"))
                .andExpect(jsonPath("$.lastSyncError").value("抓取网页失败：上游返回 503"))
                .andExpect(jsonPath("$.sourceMetadata.kwSourceId").value("kw-web-1"))
                .andExpect(jsonPath("$.sourceMetadata.lastSyncedAt").isNotEmpty())
                .andExpect(jsonPath("$.latestVersion.versionNo").value(1));
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.searchableResourceCount").value(1))
                .andExpect(jsonPath("$.failedResourceCount").value(1));

        // 3. Retry with v2 content -> SYNC_PENDING (updating), preserves searchable=1 + indexing=1
        byte[] v2Bytes = "<h1>Version 2</h1><p>Beta</p>".getBytes(StandardCharsets.UTF_8);
        org.mockito.Mockito.doReturn(new PublicWebPageFetcher.WebSnapshot("Lifecycle Doc", v2Bytes))
                .when(webPageFetcher).fetch(webUrl);
        mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resourceId", resourceId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.latestVersion.versionNo").value(2))
                .andExpect(jsonPath("$.sourceMetadata.lastSyncedAt").isNotEmpty());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.searchableResourceCount").value(1))
                .andExpect(jsonPath("$.indexingResourceCount").value(1))
                .andExpect(jsonPath("$.failedResourceCount").value(0));

        // 4. KW indexing/sync interruption failure -> SYNC_FAILED, still preserves searchable=1 + failed=1
        resourceSyncStateService.recordInboundResourceSyncEvent(
                "evt-web-v2-fail-" + resourceId, resourceId, spaceId, false, "kw-web-1",
                null, "SYNC_INTERRUPTED", "索引同步中途失败", Instant.now());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.searchableResourceCount").value(1))
                .andExpect(jsonPath("$.failedResourceCount").value(1));

        // 5. Retry with identical v2 content -> re-enqueues sync without creating duplicate v3!
        mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resourceId", resourceId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.latestVersion.versionNo").value(2));

        // 6. KW sync succeeds -> SYNCED, lastSyncError cleared, searchable=1, failed=0
        resourceSyncStateService.recordInboundResourceSyncEvent(
                "evt-web-v2-ok-" + resourceId, resourceId, spaceId, true, "kw-web-1", null, null, null, Instant.now());
        mockMvc.perform(get("/api/v1/resources/" + resourceId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNCED"))
                .andExpect(jsonPath("$.lastSyncError").doesNotExist())
                .andExpect(jsonPath("$.latestVersion.versionNo").value(2));
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.searchableResourceCount").value(1))
                .andExpect(jsonPath("$.indexingResourceCount").value(0))
                .andExpect(jsonPath("$.failedResourceCount").value(0));
    }

    @Test
    void bookmarkCanBeConvertedInPlaceToIndexedWebPagePreservingMetadataAndRecoveringFromFetchFailure()
            throws Exception {
        String sub = "oidc|bookmark-convert-" + UUID.randomUUID();
        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", sub)).andReturn().getResponse().getContentAsString())
                .path("personalSpaceId").asText());
        String kbId = objectMapper.readTree(mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Bookmark Convert KB\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();

        String bookmarkUrl = "https://example.com/saved-bookmark";
        String resPath = "/api/v1/knowledge-bases/" + kbId + "/resources";
        UUID bookmarkId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post(resPath)
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "type", "WEB_PAGE",
                                "displayName", "保留的原书签名称",
                                "source", Map.of("url", bookmarkUrl)))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("REGISTERED"))
                .andExpect(jsonPath("$.agentSyncStatus").value("NOT_APPLICABLE"))
                .andReturn().getResponse().getContentAsString()).path("id").asText());

        // 1. Fetch fails -> bookmark remains intact (still REGISTERED / METADATA_ONLY / NOT_APPLICABLE, URL intact)
        org.mockito.Mockito.doThrow(
                com.knowsphere.shared.ApiException.invalidState("无法连接目标网页"))
                .when(webPageFetcher).fetch(bookmarkUrl);
        mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resourceId", bookmarkId.toString()))))
                .andExpect(status().isUnprocessableEntity());
        mockMvc.perform(get("/api/v1/resources/" + bookmarkId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REGISTERED"))
                .andExpect(jsonPath("$.agentSyncStatus").value("NOT_APPLICABLE"))
                .andExpect(jsonPath("$.sourceMetadata.registrationMode").value("METADATA_ONLY"))
                .andExpect(jsonPath("$.sourceMetadata.url").value(bookmarkUrl));

        // 2. Retry succeeds -> promotes SAME resource ID in-place preserving name, URL & KB with zero duplicate
        org.mockito.Mockito.doReturn(
                new PublicWebPageFetcher.WebSnapshot("Fetched Title Ignored", "<h1>Converted</h1><p>Body text</p>".getBytes(StandardCharsets.UTF_8)))
                .when(webPageFetcher).fetch(bookmarkUrl);
        mockMvc.perform(post(resPath + "/web-import")
                        .header("X-Dev-User-Subject", sub).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resourceId", bookmarkId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(bookmarkId.toString()))
                .andExpect(jsonPath("$.displayName").value("保留的原书签名称"))
                .andExpect(jsonPath("$.sourceMetadata.url").value(bookmarkUrl))
                .andExpect(jsonPath("$.sourceMetadata.registrationMode").value("KW_SYNCED"))
                .andExpect(jsonPath("$.status").value("STORED"))
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.latestVersion.versionNo").value(1));

        // Verify no duplicate resource in KB list and RESOURCE_UPLOADED outbox message enqueued
        mockMvc.perform(get(resPath).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));
        assertThat(outboxService.findByAggregate("RESOURCE", bookmarkId))
                .extracting(OutboxMessageEntity::getLogicalType)
                .containsExactly("RESOURCE_UPLOADED");

        // 3. Complete sync -> searchable=1, bookmark=0
        resourceSyncStateService.recordInboundResourceSyncEvent(
                "evt-bm-ok-" + bookmarkId, bookmarkId, spaceId, true, "kw-bm-1", null, null, null, Instant.now());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resourceCount").value(1))
                .andExpect(jsonPath("$.searchableResourceCount").value(1))
                .andExpect(jsonPath("$.bookmarkResourceCount").value(0));
    }

    @Test
    void legacySyncPendingContractFileIsNotCountedAsIndexingAndCanBeBackfillSyncedViaRefresh()
            throws Exception {
        String sub = "oidc|legacy-file-sync-" + UUID.randomUUID();
        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", sub)).andReturn().getResponse().getContentAsString())
                .path("personalSpaceId").asText());
        String kbId = objectMapper.readTree(mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Legacy Sync KB\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();

        org.springframework.mock.web.MockMultipartFile file = new org.springframework.mock.web.MockMultipartFile(
                "file",
                "legacy-note.md",
                "text/markdown",
                "# Legacy Note\n\nContent from pre-KW mode.\n".getBytes(StandardCharsets.UTF_8)
        );
        UUID fileResId = UUID.fromString(objectMapper.readTree(mockMvc.perform(
                        org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart(
                                "/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                                .file(file)
                                .header("X-Dev-User-Subject", sub))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText());

        // Simulate legacy pre-KW row left in SYNC_PENDING_CONTRACT without external_source_id
        jdbcTemplate.update(
                "UPDATE resources SET agent_sync_status = 'SYNC_PENDING_CONTRACT', external_source_id = NULL WHERE id = ?",
                fileResId
        );

        // 1. Legacy SYNC_PENDING_CONTRACT must NOT be miscounted as actively indexingResourceCount
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resourceCount").value(1))
                .andExpect(jsonPath("$.searchableResourceCount").value(0))
                .andExpect(jsonPath("$.indexingResourceCount").value(0))
                .andExpect(jsonPath("$.failedResourceCount").value(0));

        // 2. Trigger one-click backfill sync via POST /api/v1/resources/{id}/refresh -> 202 SYNC_PENDING + RESOURCE_UPLOADED
        int outboxBefore = outboxService.findByAggregate("RESOURCE", fileResId).size();
        mockMvc.perform(post("/api/v1/resources/" + fileResId + "/refresh")
                        .header("X-Dev-User-Subject", sub))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.syncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.changed").value(true))
                .andExpect(jsonPath("$.jobState").value("queued"));
        assertThat(outboxService.findByAggregate("RESOURCE", fileResId)).hasSize(outboxBefore + 1);

        // Now counted as actively indexingResourceCount = 1
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.indexingResourceCount").value(1));

        // 3. Complete sync -> SYNCED + searchableResourceCount = 1
        resourceSyncStateService.recordInboundResourceSyncEvent(
                "evt-legacy-ok-" + fileResId, fileResId, spaceId, true, "kw-legacy-1", null, null, null, Instant.now());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.searchableResourceCount").value(1))
                .andExpect(jsonPath("$.indexingResourceCount").value(0));
    }

    @Test
    void syncStageDistinguishesQueuedFromIndexingAndClearsOnCompletionWithoutStaleRegression()
            throws Exception {
        String sub = "oidc|sync-stage-" + UUID.randomUUID();
        UUID spaceId = UUID.fromString(objectMapper.readTree(mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", sub)).andReturn().getResponse().getContentAsString())
                .path("personalSpaceId").asText());
        String kbId = objectMapper.readTree(mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", sub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Sync Stage KB\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();

        org.springframework.mock.web.MockMultipartFile file = new org.springframework.mock.web.MockMultipartFile(
                "file",
                "queued-note.md",
                "text/markdown",
                "# Queued Note\n\nWaiting for slot.\n".getBytes(StandardCharsets.UTF_8)
        );
        UUID fileResId = UUID.fromString(objectMapper.readTree(mockMvc.perform(
                        org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart(
                                "/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                                .file(file)
                                .header("X-Dev-User-Subject", sub))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.syncStage").value("QUEUED"))
                .andReturn().getResponse().getContentAsString()).path("id").asText());

        // Inbound RESOURCE_SYNCING transitions QUEUED -> INDEXING (and duplicate is ignored)
        var outcome1 = resourceSyncStateService.recordInboundResourceSyncingEvent(
                "evt-syncing-" + fileResId, fileResId, spaceId, "kw-src-stage-1", Instant.now());
        assertThat(outcome1).isEqualTo(com.knowsphere.inbox.InboxOutcome.PROCESSED);
        var dupOutcome = resourceSyncStateService.recordInboundResourceSyncingEvent(
                "evt-syncing-" + fileResId, fileResId, spaceId, "kw-src-stage-1", Instant.now());
        assertThat(dupOutcome).isEqualTo(com.knowsphere.inbox.InboxOutcome.DUPLICATE_IGNORED);

        mockMvc.perform(get("/api/v1/resources/" + fileResId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNC_PENDING"))
                .andExpect(jsonPath("$.syncStage").value("INDEXING"));

        // Inbound RESOURCE_SYNCED transitions to SYNCED and clears syncStage
        resourceSyncStateService.recordInboundResourceSyncEvent(
                "evt-synced-" + fileResId, fileResId, spaceId, true, "kw-src-stage-1", null, null, null, Instant.now());
        mockMvc.perform(get("/api/v1/resources/" + fileResId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNCED"))
                .andExpect(jsonPath("$.syncStage").doesNotExist());

        // Late RESOURCE_SYNCING after SYNCED is safely ignored without regressing status
        var lateOutcome = resourceSyncStateService.recordInboundResourceSyncingEvent(
                "evt-syncing-late-" + fileResId, fileResId, spaceId, "kw-src-stage-1", Instant.now());
        assertThat(lateOutcome).isEqualTo(com.knowsphere.inbox.InboxOutcome.REJECTED_STALE_STATE);
        mockMvc.perform(get("/api/v1/resources/" + fileResId).header("X-Dev-User-Subject", sub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.agentSyncStatus").value("SYNCED"))
                .andExpect(jsonPath("$.syncStage").doesNotExist());
    }
}
