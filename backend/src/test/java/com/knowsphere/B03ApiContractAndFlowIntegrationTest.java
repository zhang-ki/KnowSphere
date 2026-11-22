package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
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
class B03ApiContractAndFlowIntegrationTest {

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

    @Test
    void fullB03KnowledgeBaseAndResourceLifecycleMatchesOpenApiAndFixtures() throws Exception {
        JsonNode b03Fixture = loadFixture("b03-b04-kb-resources.json");
        JsonNode errorFixture = loadFixture("error-responses.json");
        JsonNode paginationFixture = loadFixture("pagination-and-empty-states.json");

        String aliceSub = "oidc|b03-alice-" + UUID.randomUUID();
        MvcResult aliceMe = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", aliceSub)
                        .header("X-Dev-User-Name", "Alice B03"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode aliceMeJson = objectMapper.readTree(aliceMe.getResponse().getContentAsString());
        UUID aliceUserId = UUID.fromString(aliceMeJson.path("user").path("id").asText());
        UUID spaceId = UUID.fromString(aliceMeJson.path("personalSpaceId").asText());

        // 0. Unauthenticated request rejected with 401 UNAUTHENTICATED
        MvcResult unauthRes = mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/knowledge-bases"))
                .andExpect(status().isUnauthorized())
                .andReturn();
        assertMatchesErrorEnvelopeSchema(
                objectMapper.readTree(unauthRes.getResponse().getContentAsString()),
                errorFixture.path("cases").path("unauthenticated401").path("response")
        );

        // 1. Empty KB list matches pagination fixture
        MvcResult emptyKbRes = mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/knowledge-bases?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(objectMapper.readTree(emptyKbRes.getResponse().getContentAsString()))
                .isEqualTo(paginationFixture.path("emptyKnowledgeBases").path("response"));

        // 2. Create KB matching createKnowledgeBase fixture
        JsonNode createKbReqFixture = b03Fixture.path("createKnowledgeBase").path("request").path("body");
        MvcResult createKbRes = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Request-Id", "req_b03_create_kb")
                        .header("X-Trace-Id", "trc_b03_create_kb")
                        .header("X-Dev-User-Subject", aliceSub)
                        .header("Idempotency-Key", "idem-kb-flow-001")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createKbReqFixture)))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode kbJson = objectMapper.readTree(createKbRes.getResponse().getContentAsString());
        assertExactFieldSet(kbJson, b03Fixture.path("createKnowledgeBase").path("response"));
        assertThat(kbJson.path("spaceId").asText()).isEqualTo(spaceId.toString());
        assertThat(kbJson.path("status").asText()).isEqualTo("ACTIVE");
        assertThat(kbJson.path("resourceCount").asLong()).isZero();
        assertThat(kbJson.path("createdBy").asText()).isEqualTo(aliceUserId.toString());
        assertRfc3339Utc(kbJson.path("createdAt").asText());
        assertRfc3339Utc(kbJson.path("updatedAt").asText());
        UUID kbId = UUID.fromString(kbJson.path("id").asText());

        // Create second KB and archive it
        MvcResult createKb2Res = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"2025 归档历史库\",\"description\":\"历史年度资料\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID kb2Id = UUID.fromString(objectMapper.readTree(createKb2Res.getResponse().getContentAsString()).path("id").asText());

        MvcResult archiveKbRes = mockMvc.perform(patch("/api/v1/knowledge-bases/" + kb2Id)
                        .header("X-Request-Id", "req_b03_archive_kb")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode archiveKbJson = objectMapper.readTree(archiveKbRes.getResponse().getContentAsString());
        assertExactFieldSet(archiveKbJson, b03Fixture.path("archiveKnowledgeBase").path("response"));
        assertThat(archiveKbJson.path("status").asText()).isEqualTo("ARCHIVED");

        // List KBs with status filter & pagination
        MvcResult listKbRes = mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/knowledge-bases?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode listKbJson = objectMapper.readTree(listKbRes.getResponse().getContentAsString());
        assertExactFieldSet(listKbJson, b03Fixture.path("listKnowledgeBases").path("response"));
        assertThat(listKbJson.path("total").asInt()).isEqualTo(2);

        mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/knowledge-bases?status=ACTIVE&page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(kbId.toString()));

        // Update KB name and explicitly clear description to null, then verify GET
        mockMvc.perform(patch("/api/v1/knowledge-bases/" + kbId)
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"市场与行业研究库 v2\",\"description\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("市场与行业研究库 v2"))
                .andExpect(jsonPath("$.description").isEmpty());

        // 3. Empty resources list matches pagination fixture
        MvcResult emptyResList = mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId + "/resources?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(objectMapper.readTree(emptyResList.getResponse().getContentAsString()))
                .isEqualTo(paginationFixture.path("emptyResources").path("response"));

        // 4. Register WEB_PAGE resource matching fixture
        JsonNode webReqBody = b03Fixture.path("registerWebPageResource").path("request").path("body");
        MvcResult webRes = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Request-Id", "req_b03_reg_web")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(webReqBody)))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode webJson = objectMapper.readTree(webRes.getResponse().getContentAsString());
        assertExactFieldSet(webJson, b03Fixture.path("registerWebPageResource").path("response"));
        assertExactFieldSet(webJson.path("sourceMetadata"), b03Fixture.path("registerWebPageResource").path("response").path("sourceMetadata"));
        assertThat(webJson.path("status").asText()).isEqualTo("REGISTERED");
        assertThat(webJson.path("agentSyncStatus").asText()).isEqualTo("NOT_APPLICABLE");
        assertThat(webJson.path("latestVersion").isNull()).isTrue();
        assertNoSecretOrStorageLeak(webJson);

        // 5. Register GIT_REPOSITORY resource matching fixture
        JsonNode gitReqBody = b03Fixture.path("registerGitRepositoryResource").path("request").path("body");
        MvcResult gitRes = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Request-Id", "req_b03_reg_git")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(gitReqBody)))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode gitJson = objectMapper.readTree(gitRes.getResponse().getContentAsString());
        assertExactFieldSet(gitJson, b03Fixture.path("registerGitRepositoryResource").path("response"));
        assertExactFieldSet(gitJson.path("sourceMetadata"), b03Fixture.path("registerGitRepositoryResource").path("response").path("sourceMetadata"));
        assertThat(gitJson.path("status").asText()).isEqualTo("REGISTERED");
        assertThat(gitJson.path("agentSyncStatus").asText()).isEqualTo("NOT_APPLICABLE");
        assertNoSecretOrStorageLeak(gitJson);
        UUID gitResourceId = UUID.fromString(gitJson.path("id").asText());

        // 6. Upload FILE v1 (PDF) and append v2 (PDF) matching uploadFileResource & listResourceVersions fixtures
        byte[] pdfV1 = "%PDF-1.4\n%KnowSphere v1 content\n%%EOF\n".getBytes(StandardCharsets.UTF_8);
        String shaV1 = sha256Hex(pdfV1);
        MockMultipartFile pdfPartV1 = new MockMultipartFile("file", "市场报告-v1.pdf", "application/pdf", pdfV1);

        MvcResult uploadV1Res = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(pdfPartV1)
                        .param("sourceRevision", "rev-2026-10")
                        .header("X-Request-Id", "req_b03_upload_v1")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode uploadV1Json = objectMapper.readTree(uploadV1Res.getResponse().getContentAsString());
        assertExactFieldSet(uploadV1Json, b03Fixture.path("uploadFileResource").path("response"));
        assertExactFieldSet(uploadV1Json.path("latestVersion"), b03Fixture.path("uploadFileResource").path("response").path("latestVersion"));
        assertThat(uploadV1Json.path("displayName").asText()).isEqualTo("市场报告-v1.pdf");
        assertThat(uploadV1Json.path("status").asText()).isEqualTo("STORED");
        assertThat(uploadV1Json.path("agentSyncStatus").asText()).isEqualTo("SYNC_PENDING_CONTRACT");
        assertThat(uploadV1Json.path("latestVersion").path("versionNo").asInt()).isEqualTo(1);
        assertThat(uploadV1Json.path("latestVersion").path("checksumSha256").asText()).isEqualTo(shaV1);
        assertNoSecretOrStorageLeak(uploadV1Json);
        UUID fileResourceId = UUID.fromString(uploadV1Json.path("id").asText());

        byte[] pdfV2 = "%PDF-1.7\n%KnowSphere v2 updated content\n%%EOF\n".getBytes(StandardCharsets.UTF_8);
        String shaV2 = sha256Hex(pdfV2);
        MockMultipartFile pdfPartV2 = new MockMultipartFile("file", "市场报告-v2.pdf", "application/pdf", pdfV2);

        MvcResult uploadV2Res = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(pdfPartV2)
                        .param("resourceId", fileResourceId.toString())
                        .param("displayName", "2026 市场报告")
                        .param("sourceRevision", "rev-2026-11")
                        .header("Idempotency-Key", "idem-upload-v2")
                        .header("X-Request-Id", "req_b03_upload_v2")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode uploadV2Json = objectMapper.readTree(uploadV2Res.getResponse().getContentAsString());
        assertExactFieldSet(uploadV2Json, b03Fixture.path("uploadFileResource").path("response"));
        assertThat(uploadV2Json.path("id").asText()).isEqualTo(fileResourceId.toString());
        assertThat(uploadV2Json.path("displayName").asText()).isEqualTo("2026 市场报告");
        assertThat(uploadV2Json.path("latestVersion").path("versionNo").asInt()).isEqualTo(2);
        assertThat(uploadV2Json.path("latestVersion").path("checksumSha256").asText()).isEqualTo(shaV2);
        assertNoSecretOrStorageLeak(uploadV2Json);

        // Upload valid DOCX and Markdown resources to verify multi-format support
        byte[] docxBytes = createMinimalValidDocxBytes();
        MockMultipartFile docxFile = new MockMultipartFile(
                "file",
                "draft.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                docxBytes
        );
        MvcResult docxRes = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(docxFile)
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.latestVersion.mediaType").value("application/vnd.openxmlformats-officedocument.wordprocessingml.document"))
                .andReturn();
        UUID docxResourceId = UUID.fromString(objectMapper.readTree(docxRes.getResponse().getContentAsString()).path("id").asText());

        byte[] mdBytes = ("# 知域平台笔记\n\n" + "内容".repeat(500)).getBytes(StandardCharsets.UTF_8);
        MockMultipartFile mdFile = new MockMultipartFile("file", "notes.md", "text/markdown", mdBytes);
        MvcResult mdRes = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(mdFile)
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.latestVersion.mediaType").value("text/markdown"))
                .andReturn();
        UUID mdResourceId = UUID.fromString(objectMapper.readTree(mdRes.getResponse().getContentAsString()).path("id").asText());

        // Verify KB resourceCount == 5 (web + git + pdf + docx + md)
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId)
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resourceCount").value(5));

        // 7. Verify listResourceVersions ordered newest first (v2 -> v1) and matches fixture
        MvcResult versionsRes = mockMvc.perform(get("/api/v1/resources/" + fileResourceId + "/versions?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode versionsJson = objectMapper.readTree(versionsRes.getResponse().getContentAsString());
        assertExactFieldSet(versionsJson, b03Fixture.path("listResourceVersions").path("response"));
        assertThat(versionsJson.path("total").asInt()).isEqualTo(2);
        assertThat(versionsJson.path("items").get(0).path("versionNo").asInt()).isEqualTo(2);
        assertThat(versionsJson.path("items").get(1).path("versionNo").asInt()).isEqualTo(1);
        assertNoSecretOrStorageLeak(versionsJson);

        // 8. Archive DOCX resource & verify listResources filtering (includeArchived false vs true, q, type, status)
        MvcResult archiveRes = mockMvc.perform(patch("/api/v1/resources/" + docxResourceId)
                        .header("X-Request-Id", "req_b03_archive_res")
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode archiveJson = objectMapper.readTree(archiveRes.getResponse().getContentAsString());
        assertExactFieldSet(archiveJson, b03Fixture.path("archiveResource").path("response"));
        assertThat(archiveJson.path("status").asText()).isEqualTo("ARCHIVED");
        assertThat(archiveJson.path("archivedAt").asText()).isNotBlank();
        assertNoSecretOrStorageLeak(archiveJson);

        // Default list excludes ARCHIVED (4 items), includeArchived=true includes it (5 items)
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId + "/resources?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(4));

        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId + "/resources?includeArchived=true&page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(5));

        // Filter by type=GIT_REPOSITORY & keyword q
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId + "/resources?type=GIT_REPOSITORY")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(gitResourceId.toString()));

        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId + "/resources?q=市场报告")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(fileResourceId.toString()));

        // Restore archived DOCX resource back to STORED
        mockMvc.perform(patch("/api/v1/resources/" + docxResourceId)
                        .header("X-Dev-User-Subject", aliceSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"STORED\",\"displayName\":\"正式稿.docx\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("STORED"))
                .andExpect(jsonPath("$.displayName").value("正式稿.docx"))
                .andExpect(jsonPath("$.archivedAt").isEmpty());

        // 9. Soft delete Markdown resource matching softDeleteResource fixture
        MvcResult deleteRes = mockMvc.perform(delete("/api/v1/resources/" + mdResourceId)
                        .header("X-Request-Id", "req_b03_delete_res")
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode deleteJson = objectMapper.readTree(deleteRes.getResponse().getContentAsString());
        assertExactFieldSet(deleteJson, b03Fixture.path("softDeleteResource").path("response"));
        assertThat(deleteJson.path("status").asText()).isEqualTo("DELETED");
        assertThat(deleteJson.path("deletedAt").asText()).isNotBlank();
        assertThat(deleteJson.path("latestVersion").path("status").asText()).isEqualTo("DELETED");
        assertNoSecretOrStorageLeak(deleteJson);

        // KB resourceCount now 4 (DELETED resource excluded from catalog count)
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId)
                        .header("X-Dev-User-Subject", aliceSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resourceCount").value(4));

        // 10. Verify audit_events persisted for B03 operations with correlation IDs
        List<Map<String, Object>> audits = jdbcTemplate.queryForList(
                "SELECT action, object_type, request_id, trace_id FROM audit_events WHERE request_id IN (?, ?, ?, ?, ?, ?, ?)",
                "req_b03_create_kb",
                "req_b03_archive_kb",
                "req_b03_reg_web",
                "req_b03_reg_git",
                "req_b03_upload_v2",
                "req_b03_archive_res",
                "req_b03_delete_res"
        );
        assertThat(audits).extracting(row -> (String) row.get("action"))
                .containsExactlyInAnyOrder(
                        "KNOWLEDGE_BASE_CREATED",
                        "KNOWLEDGE_BASE_ARCHIVED",
                        "RESOURCE_REGISTERED",
                        "RESOURCE_REGISTERED",
                        "RESOURCE_FILE_UPLOADED",
                        "RESOURCE_ARCHIVED",
                        "RESOURCE_SOFT_DELETED"
                );
        assertThat(audits).anySatisfy(row -> {
            assertThat(row.get("request_id")).isEqualTo("req_b03_create_kb");
            assertThat(row.get("trace_id")).isEqualTo("trc_b03_create_kb");
        });
    }

    static byte[] createMinimalValidDocxBytes() throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            zos.putNextEntry(new ZipEntry("[Content_Types].xml"));
            zos.write("<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"/>".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("word/document.xml"));
            zos.write("<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body/></w:document>"
                    .getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        return baos.toByteArray();
    }

    private static String sha256Hex(byte[] bytes) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        return HexFormat.of().formatHex(digest);
    }

    private void assertNoSecretOrStorageLeak(JsonNode node) {
        String serialized = node.toString();
        assertThat(serialized).doesNotContain("objectKey");
        assertThat(serialized).doesNotContain("object_key");
        assertThat(serialized).doesNotContain(tempStorageRoot.toAbsolutePath().toString());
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
