package com.knowsphere.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.http.Cookie;
import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * TC-07 end-to-end verification using a real local loopback virtual SMTP server
 * so the production {@link SmtpEmailSender} socket protocol, AUTH LOGIN handshake,
 * RFC-2047 UTF-8 MIME framing, verification-code extraction, cooldown, wrong/expired
 * rejection, single-use consumption, and SMTP failure fail-closed behavior are all exercised
 * without requiring an external real mailbox.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SmtpEmailRegistrationEndToEndTest {

    private static final String SMTP_USER = "noreply@knowsphere.virtual";
    private static final String SMTP_PASS = "tc07-virtual-smtp-secret-9981";
    private static final Pattern SIX_DIGIT = Pattern.compile("([0-9]{6})");
    private static final Pattern UTF8_B64_SUBJECT = Pattern.compile("=\\?UTF-8\\?B\\?([^?]+)\\?=");

    private static final VirtualSmtpServer VIRTUAL_SMTP = VirtualSmtpServer.start();

    @DynamicPropertySource
    static void registerVirtualSmtpProperties(DynamicPropertyRegistry registry) {
        registry.add("knowsphere.auth.smtp.enabled", () -> "true");
        registry.add("knowsphere.auth.smtp.host", () -> "127.0.0.1");
        registry.add("knowsphere.auth.smtp.port", VIRTUAL_SMTP::port);
        registry.add("knowsphere.auth.smtp.ssl", () -> "false");
        registry.add("knowsphere.auth.smtp.username", () -> SMTP_USER);
        registry.add("knowsphere.auth.smtp.password", () -> SMTP_PASS);
        registry.add("knowsphere.auth.smtp.from", () -> SMTP_USER);
    }

    @AfterAll
    static void stopVirtualSmtp() {
        VIRTUAL_SMTP.close();
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private EmailSenderPort emailSenderPort;

    @Autowired
    private EmailVerificationCodeRepository codeRepository;

    @Autowired
    private UserCredentialRepository credentialRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void resetVirtualMailbox() {
        VIRTUAL_SMTP.reset();
    }

    @Test
    void tc07VirtualMailboxRealSmtpRegistrationCooldownWrongCodeAndLoginLogout() throws Exception {
        // Confirm real production SmtpEmailSender is wired (not a memory mock)
        assertThat(emailSenderPort).isInstanceOf(SmtpEmailSender.class);
        assertThat(emailSenderPort.isConfigured()).isTrue();

        String email = "tc07-user-" + UUID.randomUUID().toString().substring(0, 8) + "@virtual.test";

        // 1. Send registration code over real TCP SMTP -> virtual mailbox receives MIME message
        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.purpose").value("REGISTER"));

        assertThat(VIRTUAL_SMTP.messages()).hasSize(1);
        VirtualSmtpMessage delivered = VIRTUAL_SMTP.messages().getFirst();
        assertThat(delivered.authUsername()).isEqualTo(SMTP_USER);
        assertThat(delivered.authPassword()).isEqualTo(SMTP_PASS);
        assertThat(delivered.mailFrom()).isEqualTo(SMTP_USER);
        assertThat(delivered.rcptTo()).isEqualTo(email);
        assertThat(delivered.decodedSubject()).contains("KnowSphere").contains("注册验证码");

        String code = delivered.extractSixDigitCode();
        assertThat(code).matches("^[0-9]{6}$");

        // 2. Cooldown rate limit rejects rapid resend and does NOT send a second SMTP email
        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"));
        assertThat(VIRTUAL_SMTP.messages()).hasSize(1);

        // 3. Wrong verification code is rejected and does NOT create account
        String wrongCode = code.equals("000000") ? "111111" : "000000";
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + wrongCode
                                + "\",\"password\":\"VirtualPass123!\",\"displayName\":\"Virtual User\"}"))
                .andExpect(status().isBadRequest());
        assertThat(credentialRepository.existsByEmailNormalized(email)).isFalse();

        // 4. Register with real 6-digit code extracted from SMTP wire payload -> 201 + HttpOnly cookie
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + code
                                + "\",\"password\":\"VirtualPass123!\",\"displayName\":\"Virtual User\"}"))
                .andExpect(status().isCreated())
                .andExpect(header().exists(HttpHeaders.SET_COOKIE))
                .andExpect(jsonPath("$.actor.user.email").value(email))
                .andExpect(jsonPath("$.actor.spaces[0].type").value("PERSONAL"))
                .andReturn();

        String setCookie = regRes.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertThat(setCookie).contains("HttpOnly").contains("ks_session=");
        Cookie sessionCookie = extractCookie(setCookie, "ks_session");

        // 5. Reusing the same code or registering same email again must be rejected
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + code
                                + "\",\"password\":\"VirtualPass123!\"}"))
                .andExpect(status().is4xxClientError());

        // 6. Verify authenticated /me -> logout -> /me 401 -> password login succeeds
        mockMvc.perform(get("/api/v1/me").cookie(sessionCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.email").value(email));

        mockMvc.perform(post("/api/v1/auth/logout")
                        .cookie(sessionCookie)
                        .header("Host", "localhost:3000")
                        .header("Origin", "http://localhost:3000"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.loggedOut").value(true));

        mockMvc.perform(get("/api/v1/me").cookie(sessionCookie))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"VirtualPass123!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actor.user.email").value(email));
    }

    @Test
    void tc07ExpiredVerificationCodeFromVirtualSmtpIsRejected() throws Exception {
        String email = "tc07-expired-" + UUID.randomUUID().toString().substring(0, 8) + "@virtual.test";

        mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isOk());

        assertThat(VIRTUAL_SMTP.messages()).hasSize(1);
        String code = VIRTUAL_SMTP.messages().getFirst().extractSixDigitCode();

        // Force code expiry in DB and verify registration is rejected cleanly
        int updated = jdbcTemplate.update(
                "UPDATE email_verification_codes SET expires_at = ? WHERE email_normalized = ?",
                Timestamp.from(Instant.now().minusSeconds(60)),
                email
        );
        assertThat(updated).isEqualTo(1);

        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + code
                                + "\",\"password\":\"VirtualPass123!\"}"))
                .andExpect(status().isBadRequest());
        assertThat(credentialRepository.existsByEmailNormalized(email)).isFalse();
    }

    @Test
    void tc07SmtpAuthRejectionFailsClosedWithoutPersistingCodeOrLeakingPassword() throws Exception {
        VIRTUAL_SMTP.setRejectAuth(true);
        String email = "tc07-fail-" + UUID.randomUUID().toString().substring(0, 8) + "@virtual.test";

        MvcResult res = mockMvc.perform(post("/api/v1/auth/send-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"purpose\":\"REGISTER\"}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.code").value("DEPENDENCY_UNAVAILABLE"))
                .andReturn();

        assertThat(res.getResponse().getContentAsString()).doesNotContain(SMTP_PASS);
        assertThat(codeRepository.findFirstByEmailNormalizedAndPurposeOrderByCreatedAtDesc(email, "REGISTER")).isEmpty();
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

    record VirtualSmtpMessage(
            String authUsername,
            String authPassword,
            String mailFrom,
            String rcptTo,
            String rawMime
    ) {
        String decodedSubject() {
            for (String line : rawMime.split("\\r?\\n")) {
                if (line.startsWith("Subject:")) {
                    Matcher m = UTF8_B64_SUBJECT.matcher(line);
                    if (m.find()) {
                        return new String(Base64.getDecoder().decode(m.group(1)), StandardCharsets.UTF_8);
                    }
                    return line.substring("Subject:".length()).trim();
                }
            }
            return "";
        }

        String decodedBody() {
            int sep = rawMime.indexOf("\r\n\r\n");
            String bodySection = sep >= 0 ? rawMime.substring(sep + 4) : rawMime;
            String compact = bodySection.replaceAll("\\s+", "");
            return new String(Base64.getDecoder().decode(compact), StandardCharsets.UTF_8);
        }

        String extractSixDigitCode() {
            Matcher m = SIX_DIGIT.matcher(decodedBody());
            assertThat(m.find()).as("6-digit verification code in SMTP body: %s", decodedBody()).isTrue();
            return m.group(1);
        }
    }

    static final class VirtualSmtpServer implements AutoCloseable {
        private final ServerSocket serverSocket;
        private final ExecutorService executor = Executors.newCachedThreadPool();
        private final CopyOnWriteArrayList<VirtualSmtpMessage> messages = new CopyOnWriteArrayList<>();
        private final AtomicBoolean running = new AtomicBoolean(true);
        private final AtomicBoolean rejectAuth = new AtomicBoolean(false);

        private VirtualSmtpServer(ServerSocket serverSocket) {
            this.serverSocket = serverSocket;
        }

        static VirtualSmtpServer start() {
            try {
                ServerSocket ss = new ServerSocket(0, 16, InetAddress.getLoopbackAddress());
                VirtualSmtpServer server = new VirtualSmtpServer(ss);
                server.executor.submit(server::acceptLoop);
                return server;
            } catch (IOException ex) {
                throw new IllegalStateException("Failed to start virtual SMTP server", ex);
            }
        }

        int port() {
            return serverSocket.getLocalPort();
        }

        List<VirtualSmtpMessage> messages() {
            return messages;
        }

        void reset() {
            messages.clear();
            rejectAuth.set(false);
        }

        void setRejectAuth(boolean reject) {
            rejectAuth.set(reject);
        }

        private void acceptLoop() {
            while (running.get()) {
                try {
                    Socket client = serverSocket.accept();
                    executor.submit(() -> handleClient(client));
                } catch (IOException ex) {
                    if (running.get()) {
                        break;
                    }
                }
            }
        }

        private void handleClient(Socket socket) {
            try (Socket s = socket) {
                s.setSoTimeout(10_000);
                BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                BufferedWriter out = new BufferedWriter(new OutputStreamWriter(s.getOutputStream(), StandardCharsets.UTF_8));

                writeLine(out, "220 virtual-smtp.local ESMTP Ready");
                String authUser = "";
                String authPass = "";
                String mailFrom = "";
                String rcptTo = "";

                String line;
                while ((line = in.readLine()) != null) {
                    String upper = line.toUpperCase();
                    if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
                        writeLine(out, "250-virtual-smtp.local");
                        writeLine(out, "250 AUTH LOGIN");
                    } else if (upper.equals("AUTH LOGIN")) {
                        writeLine(out, "334 VXNlcm5hbWU6");
                        String userB64 = in.readLine();
                        authUser = decodeB64(userB64);
                        writeLine(out, "334 UGFzc3dvcmQ6");
                        String passB64 = in.readLine();
                        authPass = decodeB64(passB64);
                        if (rejectAuth.get()) {
                            writeLine(out, "535 Authentication credentials invalid");
                            return;
                        }
                        writeLine(out, "235 Authentication successful");
                    } else if (upper.startsWith("MAIL FROM:")) {
                        mailFrom = stripAngles(line.substring("MAIL FROM:".length()));
                        writeLine(out, "250 OK");
                    } else if (upper.startsWith("RCPT TO:")) {
                        rcptTo = stripAngles(line.substring("RCPT TO:".length()));
                        writeLine(out, "250 OK");
                    } else if (upper.equals("DATA")) {
                        writeLine(out, "354 End data with <CR><LF>.<CR><LF>");
                        StringBuilder data = new StringBuilder();
                        String dataLine;
                        while ((dataLine = in.readLine()) != null) {
                            if (".".equals(dataLine)) {
                                break;
                            }
                            data.append(dataLine).append("\r\n");
                        }
                        messages.add(new VirtualSmtpMessage(authUser, authPass, mailFrom, rcptTo, data.toString()));
                        writeLine(out, "250 Queued");
                    } else if (upper.equals("QUIT")) {
                        writeLine(out, "221 Bye");
                        return;
                    } else {
                        writeLine(out, "500 Unrecognized command");
                    }
                }
            } catch (IOException ignored) {
                // Connection closed by client or test teardown
            }
        }

        private static void writeLine(BufferedWriter out, String text) throws IOException {
            out.write(text);
            out.write("\r\n");
            out.flush();
        }

        private static String decodeB64(String raw) {
            if (raw == null || raw.isBlank()) {
                return "";
            }
            return new String(Base64.getDecoder().decode(raw.trim()), StandardCharsets.UTF_8);
        }

        private static String stripAngles(String raw) {
            String trimmed = raw.trim();
            if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
                return trimmed.substring(1, trimmed.length() - 1).trim();
            }
            return trimmed;
        }

        @Override
        public void close() {
            running.set(false);
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
            executor.shutdownNow();
        }
    }
}
