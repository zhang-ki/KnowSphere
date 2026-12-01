package com.knowsphere.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class EmailAuthAndOrganizationIntegrationTest {

    private static final Pattern SIX_DIGIT = Pattern.compile("([0-9]{6})");

    @TestConfiguration
    static class CapturingMailConfig {
        @Bean
        @Primary
        CapturingEmailSender capturingEmailSender() {
            return new CapturingEmailSender();
        }
    }

    static class CapturingEmailSender implements EmailSenderPort {
        record SentMail(String to, String subject, String body) {
        }

        final List<SentMail> sent = new ArrayList<>();

        @Override
        public boolean isConfigured() {
            return true;
        }

        @Override
        public void sendPlainText(String recipientEmail, String subject, String body) {
            sent.add(new SentMail(recipientEmail, subject, body));
        }

        String lastCodeFor(String email) {
            for (int i = sent.size() - 1; i >= 0; i--) {
                SentMail mail = sent.get(i);
                if (mail.to().equalsIgnoreCase(email)) {
                    Matcher m = SIX_DIGIT.matcher(mail.body());
                    if (m.find()) {
                        return m.group(1);
                    }
                }
            }
            throw new AssertionError("No 6-digit code sent to " + email);
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private CapturingEmailSender mailSender;

    @Autowired
    private UserCredentialRepository credentialRepository;

    @Autowired
    private EmailVerificationCodeRepository codeRepository;

    @Autowired
    private AuthSessionRepository sessionRepository;

    @BeforeEach
    void clearCapturedMail() {
        mailSender.sent.clear();
    }

    @Test
    void fullEmailCodeRegistrationLoginLogoutAndOrgInviteFlow() throws Exception {
        String ownerEmail = "owner-" + UUID.randomUUID().toString().substring(0, 8) + "@qq.com";
        String memberEmail = "member-" + UUID.randomUUID().toString().substring(0, 8) + "@qq.com";

        // 1. Send registration code & verify cooldown rate-limit
        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + ownerEmail + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(ownerEmail));

        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + ownerEmail + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"));

        String regCode = mailSender.lastCodeFor(ownerEmail);

        // Verify code is NOT stored in plaintext in DB
        EmailVerificationCodeEntity storedCode = codeRepository
                .findFirstByEmailNormalizedAndPurposeOrderByCreatedAtDesc(ownerEmail, "REGISTER")
                .orElseThrow();
        assertThat(storedCode.getCodeHash()).doesNotContain(regCode);
        assertThat(storedCode.getCodeHash()).hasSize(64);

        // 2. Register with code + password + initial organization
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + ownerEmail + "\",\"code\":\"" + regCode
                                + "\",\"password\":\"StrongPass123!\",\"displayName\":\"Owner Zhang\",\"organizationName\":\"AI Research Lab\"}"))
                .andExpect(status().isCreated())
                .andExpect(header().exists(HttpHeaders.SET_COOKIE))
                .andExpect(jsonPath("$.actor.user.email").value(ownerEmail))
                .andExpect(jsonPath("$.actor.organizations[0].name").value("AI Research Lab"))
                .andReturn();

        String setCookie = regRes.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertThat(setCookie).contains("HttpOnly").contains("ks_session=");
        Cookie sessionCookie = extractCookie(setCookie, "ks_session");

        // Verify password is stored as BCrypt hash and session token is stored hashed
        UserCredentialEntity cred = credentialRepository.findByEmailNormalized(ownerEmail).orElseThrow();
        assertThat(cred.getPasswordHash()).startsWith("$2a$").doesNotContain("StrongPass123!");
        assertThat(sessionRepository.findByTokenHash(AuthCrypto.sha256Hex(sessionCookie.getValue()))).isPresent();

        JsonNode regJson = objectMapper.readTree(regRes.getResponse().getContentAsString());
        String orgId = regJson.at("/actor/organizations/0/id").asText();
        String teamSpaceId = null;
        for (JsonNode sp : regJson.at("/actor/spaces")) {
            if ("TEAM".equals(sp.path("type").asText())) {
                teamSpaceId = sp.path("id").asText();
            }
        }
        assertThat(teamSpaceId).isNotBlank();

        // 3. Session cookie authenticates /api/v1/me
        mockMvc.perform(get("/api/v1/me").cookie(sessionCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.email").value(ownerEmail));

        // 4. Owner invites a new teammate by email into the organization & team space
        mockMvc.perform(post("/api/v1/organizations/" + orgId + "/invitations")
                        .cookie(sessionCookie)
                        .header("Origin", "http://localhost")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + memberEmail + "\",\"orgRole\":\"MEMBER\",\"spaceId\":\""
                                + teamSpaceId + "\",\"spaceRole\":\"CONTRIBUTOR\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING"));

        // 5. Logout revokes session -> /api/v1/me returns 401
        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie)
                        .header("Origin", "http://localhost"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.loggedOut").value(true));

        mockMvc.perform(get("/api/v1/me").cookie(sessionCookie))
                .andExpect(status().isUnauthorized());

        // 6. Owner logs back in with password (wrong password rejected first)
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + ownerEmail + "\",\"password\":\"WrongPass999!\"}"))
                .andExpect(status().isUnauthorized());

        MvcResult loginRes = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + ownerEmail + "\",\"password\":\"StrongPass123!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actor.user.email").value(ownerEmail))
                .andReturn();
        Cookie newOwnerCookie = extractCookie(loginRes.getResponse().getHeader(HttpHeaders.SET_COOKIE), "ks_session");
        mockMvc.perform(get("/api/v1/me").cookie(newOwnerCookie))
                .andExpect(status().isOk());

        // 7. Invited teammate registers via email code -> automatically joins org & team space!
        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + memberEmail + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isOk());
        String memberCode = mailSender.lastCodeFor(memberEmail);

        MvcResult memberReg = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + memberEmail + "\",\"code\":\"" + memberCode
                                + "\",\"password\":\"MemberPass123!\",\"displayName\":\"Teammate Li\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.acceptedInvitations").value(1))
                .andExpect(jsonPath("$.actor.organizations[0].id").value(orgId))
                .andReturn();

        JsonNode memberJson = objectMapper.readTree(memberReg.getResponse().getContentAsString());
        boolean joinedTeamSpace = false;
        for (JsonNode sp : memberJson.at("/actor/spaces")) {
            if (teamSpaceId.equals(sp.path("id").asText()) && "CONTRIBUTOR".equals(sp.path("role").asText())) {
                joinedTeamSpace = true;
            }
        }
        assertThat(joinedTeamSpace).isTrue();
    }

    @Test
    void verificationCodeEnforcesFiveAttemptLimitAndPersistsAttemptCount() throws Exception {
        String email = "limit-" + UUID.randomUUID().toString().substring(0, 8) + "@qq.com";

        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isOk());

        String validCode = mailSender.lastCodeFor(email);
        String wrongCode = validCode.equals("000000") ? "999999" : "000000";

        // Attempts 1..4 return 400 and persist incremented attemptCount
        for (int i = 1; i <= 4; i++) {
            mockMvc.perform(post("/api/v1/auth/register")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"email\":\"" + email + "\",\"code\":\"" + wrongCode
                                    + "\",\"password\":\"StrongPass123!\"}"))
                    .andExpect(status().isBadRequest());

            EmailVerificationCodeEntity current = codeRepository
                    .findFirstByEmailNormalizedAndPurposeOrderByCreatedAtDesc(email, "REGISTER")
                    .orElseThrow();
            assertThat(current.getAttemptCount()).isEqualTo(i);
        }

        // 5th wrong attempt reaches maxAttempts=5 and returns 429 RATE_LIMITED
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + wrongCode
                                + "\",\"password\":\"StrongPass123!\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"));

        EmailVerificationCodeEntity exhausted = codeRepository
                .findFirstByEmailNormalizedAndPurposeOrderByCreatedAtDesc(email, "REGISTER")
                .orElseThrow();
        assertThat(exhausted.getAttemptCount()).isEqualTo(5);

        // Even the real valid code is now rejected with 429 RATE_LIMITED
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + validCode
                                + "\",\"password\":\"StrongPass123!\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"));
    }

    @Test
    void cookieAuthenticatedStateChangingRequestRejectsCrossSiteOriginAndAllowsSameOrigin() throws Exception {
        String email = "csrf-" + UUID.randomUUID().toString().substring(0, 8) + "@qq.com";

        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isOk());

        String code = mailSender.lastCodeFor(email);
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + code
                                + "\",\"password\":\"StrongPass123!\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        Cookie sessionCookie = extractCookie(regRes.getResponse().getHeader(HttpHeaders.SET_COOKIE), "ks_session");

        // Missing Origin/Referer/Sec-Fetch-Site on cookie-authenticated POST must fail closed (403)
        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie))
                .andExpect(status().isForbidden());

        // Cross-site Origin on cookie-authenticated POST must be rejected with 403
        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie)
                        .header("Host", "knowsphere.example.com")
                        .header("Origin", "https://evil.attacker.example"))
                .andExpect(status().isForbidden());

        // Spoofed X-Forwarded-Host must NOT bypass Origin check
        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie)
                        .header("Host", "knowsphere.example.com")
                        .header("X-Forwarded-Host", "evil.attacker.example")
                        .header("Origin", "https://evil.attacker.example"))
                .andExpect(status().isForbidden());

        // Cross-scheme Origin (http:// same host against https request, without Sec-Fetch-Site) must be rejected with 403
        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie)
                        .header("Host", "knowsphere.example.com")
                        .header("X-Forwarded-Proto", "https")
                        .header("Origin", "http://knowsphere.example.com"))
                .andExpect(status().isForbidden());

        // Cross-site Sec-Fetch-Site must be rejected with 403
        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie)
                        .header("Sec-Fetch-Site", "cross-site"))
                .andExpect(status().isForbidden());

        // Same-origin non-default port POST (e.g. Nginx proxying Host: localhost:3000) succeeds
        JsonNode regJson = objectMapper.readTree(regRes.getResponse().getContentAsString());
        String personalSpaceId = regJson.at("/actor/spaces/0/id").asText();
        mockMvc.perform(post("/api/v1/spaces/" + personalSpaceId + "/knowledge-bases")
                        .cookie(sessionCookie)
                        .header("Host", "localhost:3000")
                        .header("Origin", "http://localhost:3000")
                        .header("Sec-Fetch-Site", "same-origin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Port 3000 KB\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Port 3000 KB"));

        // Port-stripped Host: localhost with Origin: http://localhost:3000 must still be rejected with 403
        mockMvc.perform(post("/api/v1/spaces/" + personalSpaceId + "/knowledge-bases")
                        .cookie(sessionCookie)
                        .header("Host", "localhost")
                        .header("Origin", "http://localhost:3000")
                        .header("Sec-Fetch-Site", "same-origin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Mismatched Port KB\"}"))
                .andExpect(status().isForbidden());

        // Cross-port Origin on same host must still be rejected with 403
        mockMvc.perform(post("/api/v1/spaces/" + personalSpaceId + "/knowledge-bases")
                        .cookie(sessionCookie)
                        .header("Host", "localhost:3000")
                        .header("Origin", "http://localhost:9999")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Evil Port KB\"}"))
                .andExpect(status().isForbidden());

        // Internal resource sync endpoint fails closed (403) when token is unconfigured or invalid
        mockMvc.perform(get("/api/v1/internal/spaces/" + personalSpaceId
                        + "/resources/" + UUID.randomUUID()
                        + "/versions/" + UUID.randomUUID() + "/content"))
                .andExpect(status().isForbidden());

        // Same-origin HTTPS POST (with trusted proxy X-Forwarded-Proto: https) succeeds
        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie)
                        .header("Host", "knowsphere.example.com")
                        .header("X-Forwarded-Proto", "https")
                        .header("Origin", "https://knowsphere.example.com")
                        .header("Sec-Fetch-Site", "same-origin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.loggedOut").value(true));
    }

    @Test
    void concurrentVerificationCodeLoginConsumesCodeOnlyOnce() throws Exception {
        String email = "race-" + UUID.randomUUID().toString().substring(0, 8) + "@qq.com";

        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isOk());
        String regCode = mailSender.lastCodeFor(email);
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + regCode
                                + "\",\"password\":\"StrongPass123!\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"LOGIN\"}"))
                .andExpect(status().isOk());
        String loginCode = mailSender.lastCodeFor(email);

        int threads = 4;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Integer>> futures = new ArrayList<>();
        try {
            for (int i = 0; i < threads; i++) {
                Callable<Integer> task = () -> {
                    ready.countDown();
                    go.await(5, TimeUnit.SECONDS);
                    return mockMvc.perform(post("/api/v1/auth/login-code")
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"email\":\"" + email + "\",\"code\":\"" + loginCode + "\"}"))
                            .andReturn()
                            .getResponse()
                            .getStatus();
                };
                futures.add(pool.submit(task));
            }
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            go.countDown();

            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> f : futures) {
                statuses.add(f.get(15, TimeUnit.SECONDS));
            }
            long okCount = statuses.stream().filter(s -> s == 200).count();
            long rejectedCount = statuses.stream().filter(s -> s == 400).count();
            assertThat(okCount).isEqualTo(1);
            assertThat(rejectedCount).isEqualTo(threads - 1);
        } finally {
            pool.shutdownNow();
        }
    }

    private Cookie extractCookie(String setCookieHeader, String name) {
        assertThat(setCookieHeader).isNotNull();
        String prefix = name + "=";
        int start = setCookieHeader.indexOf(prefix);
        assertThat(start).isGreaterThanOrEqualTo(0);
        int end = setCookieHeader.indexOf(';', start);
        String value = end > 0
                ? setCookieHeader.substring(start + prefix.length(), end)
                : setCookieHeader.substring(start + prefix.length());
        return new Cookie(name, value);
    }
}
