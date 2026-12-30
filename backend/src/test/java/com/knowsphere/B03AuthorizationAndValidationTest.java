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
import com.knowsphere.space.SpaceRole;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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
class B03AuthorizationAndValidationTest {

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
    void rolePermissionMatrixAndCrossSpaceIdorIsolation() throws Exception {
        String ownerSub = "oidc|b03-owner-" + UUID.randomUUID();
        String adminSub = "oidc|b03-admin-" + UUID.randomUUID();
        String editorSub = "oidc|b03-editor-" + UUID.randomUUID();
        String contribSub = "oidc|b03-contrib-" + UUID.randomUUID();
        String viewerSub = "oidc|b03-viewer-" + UUID.randomUUID();
        String outsiderSub = "oidc|b03-outsider-" + UUID.randomUUID();

        provisionUser(ownerSub);
        UUID adminId = provisionUser(adminSub);
        UUID editorId = provisionUser(editorSub);
        UUID contribId = provisionUser(contribSub);
        UUID viewerId = provisionUser(viewerSub);
        provisionUser(outsiderSub);

        UUID spaceId = createTeamSpace(ownerSub);
        addMember(ownerSub, spaceId, adminId, SpaceRole.ADMIN);
        addMember(ownerSub, spaceId, editorId, SpaceRole.EDITOR);
        addMember(ownerSub, spaceId, contribId, SpaceRole.CONTRIBUTOR);
        addMember(ownerSub, spaceId, viewerId, SpaceRole.VIEWER);

        // EDITOR can create & update KB
        MvcResult kbRes = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", editorSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Editor KB\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID kbId = UUID.fromString(objectMapper.readTree(kbRes.getResponse().getContentAsString()).path("id").asText());

        mockMvc.perform(patch("/api/v1/knowledge-bases/" + kbId)
                        .header("X-Dev-User-Subject", adminSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"description\":\"Updated by admin\"}"))
                .andExpect(status().isOk());

        // CONTRIBUTOR and VIEWER CANNOT create or update KBs -> 403 FORBIDDEN (docs/01 section 4)
        for (String sub : List.of(contribSub, viewerSub)) {
            mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                            .header("X-Dev-User-Subject", sub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Blocked KB\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

            mockMvc.perform(patch("/api/v1/knowledge-bases/" + kbId)
                            .header("X-Dev-User-Subject", sub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Blocked Rename\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        }

        // CONTRIBUTOR CAN register & upload resources, update & delete
        MvcResult contribWeb = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", contribSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"WEB_PAGE\",\"displayName\":\"Contrib Page\",\"source\":{\"url\":\"https://example.org/contrib\"}}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID webId = UUID.fromString(objectMapper.readTree(contribWeb.getResponse().getContentAsString()).path("id").asText());

        MockMultipartFile mdFile = new MockMultipartFile(
                "file",
                "contrib.md",
                "text/markdown",
                "# Contributor doc\n".getBytes(StandardCharsets.UTF_8)
        );
        MvcResult contribUpload = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(mdFile)
                        .header("X-Dev-User-Subject", contribSub))
                .andExpect(status().isCreated())
                .andReturn();
        UUID fileResId = UUID.fromString(objectMapper.readTree(contribUpload.getResponse().getContentAsString()).path("id").asText());

        // VIEWER CAN read all GET endpoints -> 200 OK
        mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/knowledge-bases").header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId + "/resources").header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/resources/" + fileResId).header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/resources/" + fileResId + "/versions").header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isOk());

        // VIEWER CANNOT write/modify/delete resources -> 403 FORBIDDEN
        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"WEB_PAGE\",\"displayName\":\"Viewer Page\",\"source\":{\"url\":\"https://example.org/v\"}}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(mdFile)
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        mockMvc.perform(patch("/api/v1/resources/" + webId)
                        .header("X-Dev-User-Subject", viewerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"displayName\":\"Viewer Hack\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        mockMvc.perform(delete("/api/v1/resources/" + webId)
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        // Outsider IDOR protection: 404 NOT_FOUND across every B03 endpoint
        mockMvc.perform(get("/api/v1/spaces/" + spaceId + "/knowledge-bases").header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Idor KB\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId).header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(patch("/api/v1/knowledge-bases/" + kbId)
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/knowledge-bases/" + kbId + "/resources").header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"WEB_PAGE\",\"displayName\":\"Idor\",\"source\":{\"url\":\"https://example.org\"}}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(mdFile)
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/resources/" + fileResId).header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(patch("/api/v1/resources/" + fileResId)
                        .header("X-Dev-User-Subject", outsiderSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/v1/resources/" + fileResId)
                        .header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/resources/" + fileResId + "/versions").header("X-Dev-User-Subject", outsiderSub))
                .andExpect(status().isNotFound());
    }

    @Test
    void urlRegistrationRejectsEmbeddedCredentialsAndUnsupportedSchemesWithoutCredentialLeaks() throws Exception {
        String ownerSub = "oidc|b03-url-" + UUID.randomUUID();
        UUID kbId = createPersonalKb(ownerSub, "URL Security KB");

        // Valid https, http, ssh://git@... succeed
        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"GIT_REPOSITORY\",\"displayName\":\"SSH Git\",\"source\":{\"repositoryUrl\":\"ssh://git@example.org/team/repo.git\",\"branch\":\"main\"}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.sourceUri").value("ssh://git@example.org/team/repo.git"));

        // Embedded password/token in WEB_PAGE URL rejected -> 400 INVALID_ARGUMENT, secret not leaked
        String secretValue = "s3cr3t_tok_987654";
        List<String> badWebUrls = List.of(
                "https://alice:" + secretValue + "@example.org/private",
                "https://" + secretValue + "@example.org/private",
                "https://example.org/doc?access_token=" + secretValue,
                "ftp://example.org/file.pdf",
                "file:///etc/passwd"
        );
        for (String badUrl : badWebUrls) {
            MvcResult res = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                            .header("X-Dev-User-Subject", ownerSub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"type\":\"WEB_PAGE\",\"displayName\":\"Bad Web\",\"source\":{\"url\":\"" + badUrl + "\"}}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"))
                    .andReturn();
            assertThat(res.getResponse().getContentAsString()).doesNotContain(secretValue);
        }

        // Embedded password/token in GIT_REPOSITORY URL rejected -> 400 INVALID_ARGUMENT
        List<String> badGitUrls = List.of(
                "https://oauth2:" + secretValue + "@gitlab.example.org/org/repo.git",
                "https://" + secretValue + "@github.com/org/repo.git",
                "ssh://git:" + secretValue + "@example.org/org/repo.git",
                "ssh://" + secretValue + "@example.org/org/repo.git",
                "git://example.org/org/repo.git"
        );
        for (String badRepo : badGitUrls) {
            MvcResult res = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                            .header("X-Dev-User-Subject", ownerSub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"type\":\"GIT_REPOSITORY\",\"displayName\":\"Bad Git\",\"source\":{\"repositoryUrl\":\"" + badRepo + "\"}}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"))
                    .andReturn();
            assertThat(res.getResponse().getContentAsString()).doesNotContain(secretValue);
        }

        // JSON registration endpoint cannot register FILE type -> 400 INVALID_ARGUMENT
        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"FILE\",\"displayName\":\"Illegal\",\"source\":{}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));
    }

    @Test
    void uploadRejectsPathTraversalEmptyFilesAndSpoofedMediaSignatures() throws Exception {
        String ownerSub = "oidc|b03-upload-val-" + UUID.randomUUID();
        UUID kbId = createPersonalKb(ownerSub, "Upload Validation KB");

        // 1. Path traversal & malicious filenames -> 400 INVALID_ARGUMENT
        byte[] validPdf = "%PDF-1.4\nhello".getBytes(StandardCharsets.UTF_8);
        for (String badName : List.of("../evil.pdf", "dir/evil.pdf", "dir\\evil.pdf", "evil\0.pdf", "..", "   ")) {
            MockMultipartFile badFile = new MockMultipartFile("file", badName, "application/pdf", validPdf);
            mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                            .file(badFile)
                            .header("X-Dev-User-Subject", ownerSub))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));
        }

        // 2. Empty file (0 bytes) -> 400 INVALID_ARGUMENT
        MockMultipartFile emptyFile = new MockMultipartFile("file", "empty.pdf", "application/pdf", new byte[0]);
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(emptyFile)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // 3. Missing file part -> 400 INVALID_ARGUMENT (not 500)
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .param("displayName", "Missing File")
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"));

        // 4. Unsupported extension -> 415 UNSUPPORTED_MEDIA_TYPE
        MockMultipartFile exeFile = new MockMultipartFile(
                "file", "malware.exe", "application/octet-stream", new byte[]{'M', 'Z', 0x00, 0x01}
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(exeFile)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 5. Spoofed PDF (plain text / MZ bytes pretending to be PDF) -> 415
        MockMultipartFile spoofedPdf = new MockMultipartFile(
                "file", "fake.pdf", "application/pdf", "MZfake executable content".getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(spoofedPdf)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 6. Declared Content-Type mismatch -> 415
        MockMultipartFile wrongMimePdf = new MockMultipartFile("file", "real.pdf", "image/png", validPdf);
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(wrongMimePdf)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 6b. Windows browsers often send application/octet-stream for .py; valid UTF-8 Python passes, binary spoof fails 415
        MockMultipartFile validWinPy = new MockMultipartFile(
                "file",
                "functions.py",
                "application/octet-stream",
                "class Conv2d:\n    pass\n".getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(validWinPy)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.latestVersion.mediaType").value("text/x-python"));

        MockMultipartFile binarySpoofPy = new MockMultipartFile(
                "file",
                "spoof.py",
                "application/octet-stream",
                new byte[]{'M', 'Z', 0x00, (byte) 0xFF}
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(binarySpoofPy)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 7. Plain ZIP (missing OOXML word/ & [Content_Types].xml) renamed to .docx -> 415
        ByteArrayOutputStream plainZip = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(plainZip)) {
            zos.putNextEntry(new ZipEntry("readme.txt"));
            zos.write("not a docx".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        MockMultipartFile fakeDocx = new MockMultipartFile(
                "file",
                "fake.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                plainZip.toByteArray()
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(fakeDocx)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 8. Markdown containing NUL byte or invalid UTF-8 -> 415
        MockMultipartFile nulMd = new MockMultipartFile(
                "file", "nul.md", "text/markdown", new byte[]{'#', ' ', 'a', 0x00, 'b'}
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(nulMd)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        MockMultipartFile invalidUtf8Txt = new MockMultipartFile(
                "file", "bad.txt", "text/plain", new byte[]{(byte) 0xFF, (byte) 0xFE, 0x41}
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(invalidUtf8Txt)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 9. Valid ZIP passes cleanly
        MockMultipartFile validZip = new MockMultipartFile("file", "bundle.zip", "application/zip", plainZip.toByteArray());
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(validZip)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.latestVersion.mediaType").value("application/zip"));

        // 10. Valid UTF-8 HTML passes cleanly while binary spoofed as .html is rejected with 415
        MockMultipartFile validHtml = new MockMultipartFile(
                "file",
                "guide.html",
                "text/html",
                "<!DOCTYPE html><html><body><h1>Guide</h1><p>HTML upload works.</p></body></html>"
                        .getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(validHtml)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.latestVersion.mediaType").value("text/html"));

        MockMultipartFile binarySpoofHtml = new MockMultipartFile(
                "file",
                "spoof.html",
                "text/html",
                new byte[]{'%', 'P', 'D', 'F', '-', '1', '.', '4'}
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(binarySpoofHtml)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 11. Appending an incompatible format (.pdf onto .md) is rejected with 422 INVALID_STATE,
        // while compatible text/doc family (.html onto .md) succeeds as version 2.
        MockMultipartFile baseMd = new MockMultipartFile(
                "file",
                "policy.md",
                "text/markdown",
                "# Policy v1\nRate: 5%\n".getBytes(StandardCharsets.UTF_8)
        );
        MvcResult baseMdRes = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(baseMd)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isCreated())
                .andReturn();
        String baseMdId = objectMapper.readTree(baseMdRes.getResponse().getContentAsString()).path("id").asText();

        MockMultipartFile crossFormatPdf = new MockMultipartFile(
                "file",
                "policy.pdf",
                "application/pdf",
                "%PDF-1.4\ncross-format".getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(crossFormatPdf)
                        .param("resourceId", baseMdId)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"))
                .andExpect(jsonPath("$.error.details[0].code").value("CROSS_FORMAT_VERSION_APPEND_FORBIDDEN"));

        MockMultipartFile compatibleHtml = new MockMultipartFile(
                "file",
                "policy.html",
                "text/html",
                "<!DOCTYPE html><html><body><h1>Policy v2</h1><p>Rate: 10%</p></body></html>"
                        .getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(compatibleHtml)
                        .param("resourceId", baseMdId)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.latestVersion.versionNo").value(2))
                .andExpect(jsonPath("$.latestVersion.mediaType").value("text/html"));
    }

    @Test
    void invalidStateTransitionsIdempotencyReplayAndConcurrentVersionAppends() throws Exception {
        String ownerSub = "oidc|b03-state-" + UUID.randomUUID();
        UUID kbId = createPersonalKb(ownerSub, "State & Idempotency KB");

        // Idempotent KB creation + 409 conflict
        String kbKey = "idem-kb-" + shortId();
        MvcResult kb2Res = mockMvc.perform(post("/api/v1/spaces/" + getPersonalSpaceId(ownerSub) + "/knowledge-bases")
                        .header("X-Dev-User-Subject", ownerSub)
                        .header("Idempotency-Key", kbKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Idem KB\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String idemKbId = objectMapper.readTree(kb2Res.getResponse().getContentAsString()).path("id").asText();

        MvcResult kbReplay = mockMvc.perform(post("/api/v1/spaces/" + getPersonalSpaceId(ownerSub) + "/knowledge-bases")
                        .header("X-Dev-User-Subject", ownerSub)
                        .header("Idempotency-Key", kbKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Idem KB\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        assertThat(objectMapper.readTree(kbReplay.getResponse().getContentAsString()).path("id").asText())
                .isEqualTo(idemKbId);

        mockMvc.perform(post("/api/v1/spaces/" + getPersonalSpaceId(ownerSub) + "/knowledge-bases")
                        .header("X-Dev-User-Subject", ownerSub)
                        .header("Idempotency-Key", kbKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Tampered KB\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"))
                .andExpect(jsonPath("$.error.details[0].code").value("IDEMPOTENCY_PAYLOAD_CONFLICT"));

        // Upload v1 with Idempotency-Key + replay + 409 conflict
        MockMultipartFile fileV1 = new MockMultipartFile(
                "file", "report.pdf", "application/pdf", "%PDF-1.4\nv1".getBytes(StandardCharsets.UTF_8)
        );
        String uploadKey = "idem-upload-" + shortId();
        MvcResult upload1 = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(fileV1)
                        .header("X-Dev-User-Subject", ownerSub)
                        .header("Idempotency-Key", uploadKey))
                .andExpect(status().isCreated())
                .andReturn();
        UUID resId = UUID.fromString(objectMapper.readTree(upload1.getResponse().getContentAsString()).path("id").asText());

        MvcResult uploadReplay = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(fileV1)
                        .header("X-Dev-User-Subject", ownerSub)
                        .header("Idempotency-Key", uploadKey))
                .andExpect(status().isCreated())
                .andReturn();
        assertThat(objectMapper.readTree(uploadReplay.getResponse().getContentAsString()).path("id").asText())
                .isEqualTo(resId.toString());

        MockMultipartFile differentFile = new MockMultipartFile(
                "file", "report.pdf", "application/pdf", "%PDF-1.4\ndifferent-bytes".getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(differentFile)
                        .header("X-Dev-User-Subject", ownerSub)
                        .header("Idempotency-Key", uploadKey))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"))
                .andExpect(jsonPath("$.error.details[0].code").value("IDEMPOTENCY_PAYLOAD_CONFLICT"));

        // Concurrent version appends to same resourceId -> sequential versions 2, 3, 4, 5
        int threads = 4;
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<Integer> versionNos = new ArrayList<>();
        try {
            List<Future<Integer>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                final int idx = i;
                futures.add(pool.submit(() -> {
                    MockMultipartFile part = new MockMultipartFile(
                            "file",
                            "report-v.pdf",
                            "application/pdf",
                            ("%PDF-1.4\nconcurrent-" + idx).getBytes(StandardCharsets.UTF_8)
                    );
                    ready.countDown();
                    start.await();
                    MvcResult res = mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                                    .file(part)
                                    .param("resourceId", resId.toString())
                                    .header("X-Dev-User-Subject", ownerSub))
                            .andExpect(status().isCreated())
                            .andReturn();
                    return objectMapper.readTree(res.getResponse().getContentAsString())
                            .path("latestVersion").path("versionNo").asInt();
                }));
            }
            ready.await();
            start.countDown();
            for (Future<Integer> f : futures) {
                versionNos.add(f.get());
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(versionNos).containsExactlyInAnyOrder(2, 3, 4, 5);

        // Cross-type transition rejected -> 422 INVALID_STATE
        mockMvc.perform(patch("/api/v1/resources/" + resId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"REGISTERED\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        // Archive resource -> append version rejected (422) -> edit displayName rejected (422)
        mockMvc.perform(patch("/api/v1/resources/" + resId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(differentFile)
                        .param("resourceId", resId.toString())
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        mockMvc.perform(patch("/api/v1/resources/" + resId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"displayName\":\"Should Fail\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        // Soft delete -> further PATCH, DELETE, upload return 422 INVALID_STATE
        mockMvc.perform(delete("/api/v1/resources/" + resId)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DELETED"));

        mockMvc.perform(patch("/api/v1/resources/" + resId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"STORED\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        mockMvc.perform(delete("/api/v1/resources/" + resId)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(differentFile)
                        .param("resourceId", resId.toString())
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        // Archived KB blocks resource registration & upload -> 422 INVALID_STATE
        mockMvc.perform(patch("/api/v1/knowledge-bases/" + kbId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ARCHIVED\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"WEB_PAGE\",\"displayName\":\"Blocked\",\"source\":{\"url\":\"https://example.org\"}}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(differentFile)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));

        // Archived Space blocks KB creation -> 422 INVALID_STATE
        UUID personalSpaceId = getPersonalSpaceId(ownerSub);
        jdbcTemplate.update("UPDATE spaces SET status = 'ARCHIVED' WHERE id = ?", personalSpaceId);
        mockMvc.perform(post("/api/v1/spaces/" + personalSpaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Archived Space KB\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("INVALID_STATE"));
    }

    @Test
    void resourceDisplayNameSupportsSafeOwnerRepoAndRejectsUnsafePathNamesUpfront() throws Exception {
        String ownerSub = "oidc|b03-display-name-" + UUID.randomUUID();
        UUID kbId = createPersonalKb(ownerSub, "DisplayName Validation KB");

        // Legal owner/repo name accepted on GitHub repository registration
        MvcResult ownerRepoCreated = mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"GIT_REPOSITORY\",\"displayName\":\"octocat/Hello-World\",\"source\":{\"repositoryUrl\":\"https://github.com/octocat/Hello-World\"}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.displayName").value("octocat/Hello-World"))
                .andReturn();
        String resourceId = objectMapper.readTree(ownerRepoCreated.getResponse().getContentAsString())
                .path("id").asText();

        // Legal plain display names accepted on rename
        mockMvc.perform(patch("/api/v1/resources/" + resourceId)
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"displayName\":\"pallets/itsdangerous\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").value("pallets/itsdangerous"));

        // Unsafe path / traversal / backslash / drive / multi-slash names rejected upfront with 400
        List<String> invalidDisplayNames = List.of(
                "/etc/passwd",
                "../escape",
                "octocat/..",
                "./Hello-World",
                "a/b/c",
                "octocat//Hello-World",
                "octocat/",
                "/Hello-World",
                "octocat\\Hello-World",
                "C:\\repo\\demo",
                "C:repo"
        );
        for (String badName : invalidDisplayNames) {
            String escaped = objectMapper.writeValueAsString(badName);
            mockMvc.perform(post("/api/v1/knowledge-bases/" + kbId + "/resources")
                            .header("X-Dev-User-Subject", ownerSub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"type\":\"GIT_REPOSITORY\",\"displayName\":" + escaped + ",\"source\":{\"repositoryUrl\":\"https://github.com/octocat/Hello-World\"}}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"))
                    .andExpect(jsonPath("$.error.details[0].code").value("INVALID_DISPLAY_NAME"));

            mockMvc.perform(patch("/api/v1/resources/" + resourceId)
                            .header("X-Dev-User-Subject", ownerSub)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"displayName\":" + escaped + "}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ARGUMENT"))
                    .andExpect(jsonPath("$.error.details[0].code").value("INVALID_DISPLAY_NAME"));
        }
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

    private UUID createPersonalKb(String subject, String name) throws Exception {
        UUID spaceId = getPersonalSpaceId(subject);
        MvcResult kbRes = mockMvc.perform(post("/api/v1/spaces/" + spaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", subject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(kbRes.getResponse().getContentAsString()).path("id").asText());
    }

    private UUID createTeamSpace(String ownerSub) throws Exception {
        MvcResult orgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Matrix Org\",\"slug\":\"b03-org-" + shortId() + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String orgId = objectMapper.readTree(orgRes.getResponse().getContentAsString()).path("id").asText();

        MvcResult spaceRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Matrix Space\",\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\"}"))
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

    private String shortId() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
