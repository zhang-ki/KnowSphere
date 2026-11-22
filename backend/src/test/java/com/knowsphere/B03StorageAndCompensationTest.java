package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.UserStatus;
import com.knowsphere.resource.ResourceObjectContent;
import com.knowsphere.resource.ResourceService;
import com.knowsphere.resource.ResourceVersionRepository;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.IdempotencyRecordRepository;
import com.knowsphere.storage.LocalObjectStorageAdapter;
import com.knowsphere.storage.ObjectStorageKeyGenerator;
import com.knowsphere.storage.ObjectStoragePort;
import com.knowsphere.storage.StorageProperties;
import com.knowsphere.storage.StoredObjectContent;
import com.knowsphere.storage.StoredObjectMetadata;
import com.knowsphere.storage.UnavailableObjectStorageAdapter;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class B03StorageAndCompensationTest {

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
    private ResourceService resourceService;

    @MockitoSpyBean
    private ObjectStoragePort objectStoragePort;

    @MockitoSpyBean
    private ResourceVersionRepository resourceVersionRepository;

    @MockitoSpyBean
    private IdempotencyRecordRepository idempotencyRecordRepository;

    @Test
    void localObjectStorageRejectsPathTraversalAndSupportsPutLoadDelete() throws Exception {
        StorageProperties props = new StorageProperties();
        Path adapterRoot = tempStorageRoot.resolve("unit-adapter");
        props.setLocalRoot(adapterRoot.toString());
        LocalObjectStorageAdapter adapter = new LocalObjectStorageAdapter(props);

        // Path traversal / invalid key variants rejected
        for (String badKey : List.of(
                "",
                "   ",
                "../escape.txt",
                "spaces/../../etc/passwd",
                "/absolute/path.pdf",
                "spaces\\windows\\file.pdf",
                "spaces/nul\0byte/file.pdf",
                "spaces/./file.pdf",
                "spaces/name with spaces/file.pdf"
        )) {
            assertThatThrownBy(() -> adapter.resolveSafePath(badKey))
                    .isInstanceOf(ApiException.class)
                    .extracting(ex -> ((ApiException) ex).errorCode())
                    .isEqualTo(ErrorCode.INVALID_ARGUMENT);
        }

        UUID spaceId = UUID.randomUUID();
        UUID kbId = UUID.randomUUID();
        UUID resId = UUID.randomUUID();
        UUID objId = UUID.randomUUID();
        String key = ObjectStorageKeyGenerator.forResourceVersion(spaceId, kbId, resId, 1, objId);
        assertThat(key).isEqualTo("spaces/" + spaceId + "/kbs/" + kbId + "/resources/" + resId + "/v1/" + objId);

        byte[] payload = "%PDF-1.4\nhello".getBytes(StandardCharsets.UTF_8);
        StoredObjectMetadata meta = adapter.putObject(key, new ByteArrayInputStream(payload), payload.length, "application/pdf");
        assertThat(meta.sizeBytes()).isEqualTo(payload.length);
        assertThat(meta.checksumSha256()).hasSize(64);
        assertThat(adapterRoot.resolve(key).normalize().startsWith(adapterRoot.toAbsolutePath().normalize())).isTrue();

        try (StoredObjectContent loaded = adapter.loadObject(key)) {
            assertThat(loaded.sizeBytes()).isEqualTo(payload.length);
            assertThat(loaded.content().readAllBytes()).isEqualTo(payload);
        }

        assertThat(adapter.deleteObject(key)).isTrue();
        assertThat(adapter.deleteObject(key)).isFalse();
        assertThatThrownBy(() -> adapter.loadObject(key))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE);

        // Unavailable adapter fails closed with 503 DEPENDENCY_UNAVAILABLE
        UnavailableObjectStorageAdapter unavailable = new UnavailableObjectStorageAdapter();
        assertThatThrownBy(() -> unavailable.putObject(key, new ByteArrayInputStream(payload), payload.length, "application/pdf"))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE);
        assertThatThrownBy(() -> unavailable.loadObject(key))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE);
        assertThatThrownBy(() -> unavailable.deleteObject(key))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }

    @Test
    void databaseRollbackCompensatesByDeletingWrittenObjectFromStorage() throws Exception {
        String ownerSub = "oidc|comp-owner-" + UUID.randomUUID();
        UUID kbId = createPersonalKb(ownerSub, "Compensation KB");

        long filesBefore = countRegularFiles(tempStorageRoot);

        // Case 1: DB failure during resource_versions save
        doThrow(new DataIntegrityViolationException("Simulated DB failure on resource_version save"))
                .when(resourceVersionRepository)
                .saveAndFlush(any());

        MockMultipartFile pdfFile = new MockMultipartFile(
                "file",
                "rollback-test.pdf",
                "application/pdf",
                "%PDF-1.4\nrollback content".getBytes(StandardCharsets.UTF_8)
        );

        try {
            mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                            .file(pdfFile)
                            .param("displayName", "Rollback Test PDF")
                            .header("X-Dev-User-Subject", ownerSub)
                            .header("Idempotency-Key", "idem-comp-001"))
                    .andExpect(status().is5xxServerError())
                    .andExpect(jsonPath("$.error.code").value("INTERNAL_ERROR"));
        } finally {
            reset(resourceVersionRepository);
        }

        assertThat(countRegularFiles(tempStorageRoot)).isEqualTo(filesBefore);

        // Case 2: DB failure AFTER uploadFileInternal returns (during IdempotencyService saveRecord)
        doThrow(new DataIntegrityViolationException("Simulated DB failure on idempotency save"))
                .when(idempotencyRecordRepository)
                .saveAndFlush(any());

        try {
            mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                            .file(pdfFile)
                            .param("displayName", "Rollback Test PDF 2")
                            .header("X-Dev-User-Subject", ownerSub)
                            .header("Idempotency-Key", "idem-comp-002"))
                    .andExpect(status().is5xxServerError())
                    .andExpect(jsonPath("$.error.code").value("INTERNAL_ERROR"));
        } finally {
            reset(idempotencyRecordRepository);
        }

        Integer resourceRows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM resources WHERE knowledge_base_id = ?",
                Integer.class,
                kbId
        );
        Integer versionRows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM resource_versions rv JOIN resources r ON r.id = rv.resource_id WHERE r.knowledge_base_id = ?",
                Integer.class,
                kbId
        );
        assertThat(resourceRows).isZero();
        assertThat(versionRows).isZero();
        assertThat(countRegularFiles(tempStorageRoot)).isEqualTo(filesBefore);
    }

    @Test
    void storageWriteFailureReturns503AndLeavesNoDatabaseRecords() throws Exception {
        String ownerSub = "oidc|storage-down-" + UUID.randomUUID();
        UUID kbId = createPersonalKb(ownerSub, "Storage Down KB");

        doThrow(new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "平台对象存储写入失败，请稍后重试"))
                .when(objectStoragePort)
                .putObject(anyString(), any(), anyLong(), anyString());

        MockMultipartFile mdFile = new MockMultipartFile(
                "file",
                "notes.md",
                "text/markdown",
                "# Storage failure test\n".getBytes(StandardCharsets.UTF_8)
        );

        try {
            mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                            .file(mdFile)
                            .header("X-Dev-User-Subject", ownerSub)
                            .header("Idempotency-Key", "idem-storage-down-001"))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.error.code").value("DEPENDENCY_UNAVAILABLE"));
        } finally {
            reset(objectStoragePort);
        }

        Integer resourceRows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM resources WHERE knowledge_base_id = ?",
                Integer.class,
                kbId
        );
        Integer idemRows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM idempotency_records WHERE idempotency_key = ?",
                Integer.class,
                "idem-storage-down-001"
        );
        assertThat(resourceRows).isZero();
        assertThat(idemRows).isZero();
    }

    @Test
    void controlledObjectReadRevalidatesSpaceMembershipOnEveryAccess() throws Exception {
        String ownerSub = "oidc|read-owner-" + UUID.randomUUID();
        String viewerSub = "oidc|read-viewer-" + UUID.randomUUID();
        String outsiderSub = "oidc|read-outsider-" + UUID.randomUUID();

        ActorPrincipal owner = provisionActor(ownerSub, "Owner");
        ActorPrincipal viewer = provisionActor(viewerSub, "Viewer");
        ActorPrincipal outsider = provisionActor(outsiderSub, "Outsider");

        MvcResult orgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Read Auth Org\",\"slug\":\"read-auth-" + shortId() + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String orgId = objectMapper.readTree(orgRes.getResponse().getContentAsString()).path("id").asText();

        MvcResult spaceRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Read Auth Space\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID spaceId = UUID.fromString(objectMapper.readTree(spaceRes.getResponse().getContentAsString()).path("id").asText());

        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/members")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + viewer.userId() + "\",\"role\":\"VIEWER\"}"))
                .andExpect(status().isCreated());

        MvcResult kbRes = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Read Auth KB\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID kbId = UUID.fromString(objectMapper.readTree(kbRes.getResponse().getContentAsString()).path("id").asText());

        byte[] contentV1 = "# Confidential Markdown v1\nHello KnowSphere".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile safeMdFile = new MockMultipartFile(
                "file",
                "confidential.md",
                "text/markdown",
                contentV1
        );

        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(safeMdFile)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode uploadJson = objectMapper.readTree(uploadRes.getResponse().getContentAsString());
        UUID resourceId = UUID.fromString(uploadJson.path("id").asText());
        UUID versionId = UUID.fromString(uploadJson.path("latestVersion").path("id").asText());

        // Active VIEWER can read content via controlled port/service
        try (ResourceObjectContent obj = resourceService.loadResourceVersionContent(viewer, resourceId, versionId)) {
            assertThat(obj.fileName()).isEqualTo("confidential.md");
            assertThat(obj.content().readAllBytes()).isEqualTo(contentV1);
        }

        // Outsider gets 404 NOT_FOUND even knowing exact resourceId and versionId
        assertThatThrownBy(() -> resourceService.loadResourceVersionContent(outsider, resourceId, versionId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);

        // Remove viewer from space -> subsequent read immediately rejected with 404 NOT_FOUND
        mockMvc.perform(patch("/api/v1/spaces/" + spaceId + "/members/" + viewer.userId())
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"REMOVED\"}"))
                .andExpect(status().isOk());

        assertThatThrownBy(() -> resourceService.loadResourceVersionContent(viewer, resourceId, versionId))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);

        // Owner still reads cleanly
        try (ResourceObjectContent obj = resourceService.loadLatestResourceContent(owner, resourceId)) {
            assertThat(obj.content().readAllBytes()).isEqualTo(contentV1);
        }

        // Verify stored object key does NOT contain raw filename and follows UUID structure
        String storedKey = jdbcTemplate.queryForObject(
                "SELECT object_key FROM resource_versions WHERE id = ?",
                String.class,
                versionId
        );
        assertThat(storedKey).startsWith("spaces/" + spaceId + "/kbs/" + kbId + "/resources/" + resourceId + "/v1/");
        assertThat(storedKey).doesNotContain("confidential.md");
    }

    private UUID createPersonalKb(String subject, String name) throws Exception {
        MvcResult meRes = mockMvc.perform(get("/api/v1/me").header("X-Dev-User-Subject", subject))
                .andExpect(status().isOk())
                .andReturn();
        String spaceId = objectMapper.readTree(meRes.getResponse().getContentAsString()).path("personalSpaceId").asText();

        MvcResult kbRes = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", subject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(kbRes.getResponse().getContentAsString()).path("id").asText());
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

    private long countRegularFiles(Path root) throws Exception {
        if (!Files.exists(root)) {
            return 0L;
        }
        try (Stream<Path> walk = Files.walk(root)) {
            return walk.filter(Files::isRegularFile).count();
        }
    }

    private String shortId() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
