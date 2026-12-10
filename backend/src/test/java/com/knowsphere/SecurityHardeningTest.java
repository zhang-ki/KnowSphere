package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.auth.UserCredentialEntity;
import com.knowsphere.organization.OrganizationMemberEntity;
import com.knowsphere.organization.OrganizationMemberRepository;
import com.knowsphere.organization.OrganizationMemberRole;
import com.knowsphere.organization.OrganizationMemberStatus;
import com.knowsphere.resource.ResourceUrlValidator;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.PaginationParams;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SecurityHardeningTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private OrganizationMemberRepository organizationMemberRepository;

    @Test
    void orgAdminCannotBypassSpaceRbacViaInvitationAndNonAdminCannotListInvitations() throws Exception {
        String ownerSub = "oidc|sec-owner-" + UUID.randomUUID();
        String rogueAdminSub = "oidc|sec-admin-" + UUID.randomUUID();
        String viewerSub = "oidc|sec-viewer-" + UUID.randomUUID();

        UUID ownerUserId = getCurrentUserId(ownerSub);
        UUID rogueAdminUserId = getCurrentUserId(rogueAdminSub);
        UUID viewerUserId = getCurrentUserId(viewerSub);
        assertThat(ownerUserId).isNotNull();

        // Owner creates organization and a private team space inside it
        String slug = "sec-org-" + UUID.randomUUID().toString().substring(0, 8);
        MvcResult orgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Security Test Org\",\"slug\":\"" + slug + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID orgId = UUID.fromString(objectMapper.readTree(orgRes.getResponse().getContentAsString()).get("id").asText());

        MvcResult spaceRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"TEAM\",\"organizationId\":\"" + orgId + "\",\"name\":\"Restricted Team Space\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID restrictedSpaceId = UUID.fromString(objectMapper.readTree(spaceRes.getResponse().getContentAsString()).get("id").asText());

        // Grant rogueAdmin ADMIN role on the org ONLY (NOT a member of restrictedSpaceId)
        Instant now = Instant.now();
        organizationMemberRepository.saveAndFlush(new OrganizationMemberEntity(
                UUID.randomUUID(), orgId, rogueAdminUserId, OrganizationMemberRole.ADMIN,
                OrganizationMemberStatus.ACTIVE, now, now
        ));
        // Grant viewer MEMBER role on the org
        organizationMemberRepository.saveAndFlush(new OrganizationMemberEntity(
                UUID.randomUUID(), orgId, viewerUserId, OrganizationMemberRole.MEMBER,
                OrganizationMemberStatus.ACTIVE, now, now
        ));

        // 1. Rogue org admin attempts to invite themselves/someone into restrictedSpaceId -> MUST BE DENIED (404/403)
        mockMvc.perform(post("/api/v1/organizations/" + orgId + "/invitations")
                        .header("X-Dev-User-Subject", rogueAdminSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"escalate@example.com\",\"orgRole\":\"MEMBER\",\"spaceId\":\""
                                + restrictedSpaceId + "\",\"spaceRole\":\"ADMIN\"}"))
                .andExpect(status().isNotFound());

        // 2. Owner CAN invite into restrictedSpaceId (since owner manages the space)
        mockMvc.perform(post("/api/v1/organizations/" + orgId + "/invitations")
                        .header("X-Dev-User-Subject", ownerSub)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"legit@example.com\",\"orgRole\":\"MEMBER\",\"spaceId\":\""
                                + restrictedSpaceId + "\",\"spaceRole\":\"VIEWER\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value("legit@example.com"));

        // 3. Regular org MEMBER cannot list org invitations (no invitee email leak)
        mockMvc.perform(get("/api/v1/organizations/" + orgId + "/invitations")
                        .header("X-Dev-User-Subject", viewerSub))
                .andExpect(status().isForbidden());
    }

    @Test
    void uploadRejectsZipSlipAndDecompressionBomb() throws Exception {
        String ownerSub = "oidc|sec-zip-" + UUID.randomUUID();
        UUID kbId = createPersonalKb(ownerSub, "Zip Security KB");

        // 1. Zip-Slip entry path traversal -> 415
        ByteArrayOutputStream slipOut = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(slipOut, StandardCharsets.UTF_8)) {
            zos.putNextEntry(new ZipEntry("../escape.md"));
            zos.write("# escape".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        MockMultipartFile slipZip = new MockMultipartFile("file", "slip.zip", "application/zip", slipOut.toByteArray());
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(slipZip)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType());

        // 2. High-ratio ZIP bomb (> 4 MiB uncompressed from a few KB compressed) -> 415
        ByteArrayOutputStream bombOut = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(bombOut, StandardCharsets.UTF_8)) {
            zos.putNextEntry(new ZipEntry("bomb.txt"));
            byte[] zeros = new byte[64 * 1024];
            for (int i = 0; i < 80; i++) { // 5 MiB uncompressed, ~5 KB compressed
                zos.write(zeros);
            }
            zos.closeEntry();
        }
        assertThat(bombOut.size()).isLessThan(32 * 1024);
        MockMultipartFile bombZip = new MockMultipartFile("file", "bomb.zip", "application/zip", bombOut.toByteArray());
        mockMvc.perform(multipart("/api/v1/knowledge-bases/" + kbId + "/resources/upload")
                        .file(bombZip)
                        .header("X-Dev-User-Subject", ownerSub))
                .andExpect(status().isUnsupportedMediaType());
    }

    @Test
    void gitUrlValidatorRejectsLoopbackPrivateAndInternalHosts() {
        for (String internalUrl : List.of(
                "https://127.0.0.1/org/repo.git",
                "http://localhost/org/repo.git",
                "https://169.254.169.254/latest/meta-data",
                "https://10.0.0.5/org/repo.git",
                "https://host.docker.internal/org/repo.git",
                "ssh://git@[::1]/org/repo.git"
        )) {
            assertThatThrownBy(() -> ResourceUrlValidator.validateGitRepositoryUrl(internalUrl))
                    .isInstanceOf(ApiException.class);
        }
    }

    @Test
    void paginationRejectsOverflowingPageAndLockoutCounterResetsAfterExpiry() {
        assertThatThrownBy(() -> PaginationParams.toPageable(30_000_000, 100, Sort.unsorted()))
                .isInstanceOf(ApiException.class);

        Instant t0 = Instant.parse("2026-12-10T00:00:00Z");
        UserCredentialEntity cred = new UserCredentialEntity(
                UUID.randomUUID(), "user@example.com", "$2a$10$hash", true, t0
        );
        Instant lockUntil = t0.plusSeconds(900);
        for (int i = 0; i < 5; i++) {
            cred.recordLoginFailure(5, lockUntil, t0.plusSeconds(i));
        }
        assertThat(cred.getLockedUntil()).isEqualTo(lockUntil);

        // After lockout expires, a single typo must reset failedLoginAttempts to 1 and NOT re-lock immediately
        Instant afterExpiry = lockUntil.plusSeconds(10);
        cred.recordLoginFailure(5, afterExpiry.plusSeconds(900), afterExpiry);
        assertThat(cred.getFailedLoginAttempts()).isEqualTo(1);
        assertThat(cred.getLockedUntil()).isNull();
    }

    private UUID getCurrentUserId(String subject) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", subject))
                .andExpect(status().isOk())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).get("user").get("id").asText());
    }

    private UUID createPersonalKb(String subject, String name) throws Exception {
        MvcResult meRes = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", subject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode me = objectMapper.readTree(meRes.getResponse().getContentAsString());
        String personalSpaceId = me.get("personalSpaceId").asText();

        MvcResult kbRes = mockMvc.perform(post("/api/v1/spaces/" + personalSpaceId + "/knowledge-bases")
                        .header("X-Dev-User-Subject", subject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(kbRes.getResponse().getContentAsString()).get("id").asText());
    }
}
