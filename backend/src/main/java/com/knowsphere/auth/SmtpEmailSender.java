package com.knowsphere.auth;

import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Pure JDK SMTPS (SSL) client compatible with QQ Mail (smtp.qq.com:465) without external mail JARs.
 */
@Component
public class SmtpEmailSender implements EmailSenderPort {

    private static final Logger log = LoggerFactory.getLogger(SmtpEmailSender.class);
    private static final int TIMEOUT_MS = 15_000;

    private final AuthProperties authProperties;

    public SmtpEmailSender(AuthProperties authProperties) {
        this.authProperties = authProperties;
    }

    @Override
    public boolean isConfigured() {
        AuthProperties.Smtp smtp = authProperties.getSmtp();
        return smtp != null
                && smtp.isEnabled()
                && smtp.getHost() != null && !smtp.getHost().isBlank()
                && smtp.getUsername() != null && !smtp.getUsername().isBlank()
                && smtp.getPassword() != null && !smtp.getPassword().isBlank();
    }

    @Override
    public void sendPlainText(String recipientEmail, String subject, String body) {
        if (!isConfigured()) {
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "邮件发送服务未配置，请联系管理员配置 QQ SMTP");
        }
        AuthProperties.Smtp smtp = authProperties.getSmtp();
        String from = (smtp.getFrom() == null || smtp.getFrom().isBlank()) ? smtp.getUsername().trim() : smtp.getFrom().trim();
        String username = smtp.getUsername().trim();
        String password = smtp.getPassword().trim();
        String recipient = recipientEmail.trim();

        try (Socket socket = openSocket(smtp)) {
            socket.setSoTimeout(TIMEOUT_MS);
            BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8));

            expectCode(readResponse(reader), 220, "SMTP greeting");
            sendCommand(writer, "EHLO knowsphere.local");
            expectCode(readResponse(reader), 250, "EHLO");

            sendCommand(writer, "AUTH LOGIN");
            expectCode(readResponse(reader), 334, "AUTH LOGIN");
            sendCommand(writer, Base64.getEncoder().encodeToString(username.getBytes(StandardCharsets.UTF_8)));
            expectCode(readResponse(reader), 334, "AUTH username");
            sendCommand(writer, Base64.getEncoder().encodeToString(password.getBytes(StandardCharsets.UTF_8)));
            expectCode(readResponse(reader), 235, "AUTH password");

            sendCommand(writer, "MAIL FROM:<" + sanitizeHeader(from) + ">");
            expectCode(readResponse(reader), 250, "MAIL FROM");

            sendCommand(writer, "RCPT TO:<" + sanitizeHeader(recipient) + ">");
            expectCode(readResponse(reader), 250, "RCPT TO");

            sendCommand(writer, "DATA");
            expectCode(readResponse(reader), 354, "DATA");

            String encodedSubject = "=?UTF-8?B?" + Base64.getEncoder().encodeToString(subject.getBytes(StandardCharsets.UTF_8)) + "?=";
            String encodedBody = Base64.getMimeEncoder(76, "\r\n".getBytes(StandardCharsets.US_ASCII))
                    .encodeToString(body.getBytes(StandardCharsets.UTF_8));
            String dateHeader = DateTimeFormatter.RFC_1123_DATE_TIME.format(ZonedDateTime.now(ZoneOffset.UTC));
            String messageId = "<" + UUID.randomUUID() + "@knowsphere.local>";

            StringBuilder mime = new StringBuilder();
            mime.append("From: KnowSphere <").append(sanitizeHeader(from)).append(">\r\n");
            mime.append("To: <").append(sanitizeHeader(recipient)).append(">\r\n");
            mime.append("Subject: ").append(encodedSubject).append("\r\n");
            mime.append("Date: ").append(dateHeader).append("\r\n");
            mime.append("Message-ID: ").append(messageId).append("\r\n");
            mime.append("MIME-Version: 1.0\r\n");
            mime.append("Content-Type: text/plain; charset=UTF-8\r\n");
            mime.append("Content-Transfer-Encoding: base64\r\n");
            mime.append("\r\n");
            mime.append(encodedBody).append("\r\n");
            mime.append(".\r\n");

            writer.write(mime.toString());
            writer.flush();
            expectCode(readResponse(reader), 250, "DATA commit");

            try {
                sendCommand(writer, "QUIT");
                readResponse(reader);
            } catch (IOException ignored) {
                // Best-effort QUIT after 250 OK commit
            }
        } catch (ApiException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("SMTP delivery failed host={} port={} error={}", smtp.getHost(), smtp.getPort(), ex.getClass().getSimpleName());
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "验证码邮件发送失败，请稍后重试或检查 SMTP 配置");
        }
    }

    private Socket openSocket(AuthProperties.Smtp smtp) throws IOException {
        String host = smtp.getHost().trim();
        if (smtp.isSsl()) {
            SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
            SSLSocket sslSocket = (SSLSocket) factory.createSocket();
            SSLParameters params = sslSocket.getSSLParameters();
            params.setEndpointIdentificationAlgorithm("HTTPS");
            if (!host.isEmpty() && !host.contains(":") && !host.matches("^[0-9.]+$")) {
                params.setServerNames(List.of(new SNIHostName(host)));
            }
            sslSocket.setSSLParameters(params);
            sslSocket.connect(new InetSocketAddress(host, smtp.getPort()), TIMEOUT_MS);
            sslSocket.setSoTimeout(TIMEOUT_MS);
            sslSocket.startHandshake();
            return sslSocket;
        }
        Socket socket = new Socket();
        socket.connect(new InetSocketAddress(host, smtp.getPort()), TIMEOUT_MS);
        return socket;
    }

    private void sendCommand(BufferedWriter writer, String command) throws IOException {
        writer.write(command);
        writer.write("\r\n");
        writer.flush();
    }

    private String readResponse(BufferedReader reader) throws IOException {
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) {
            sb.append(line).append('\n');
            if (line.length() < 4 || line.charAt(3) != '-') {
                break;
            }
        }
        return sb.toString().trim();
    }

    private void expectCode(String response, int expectedCode, String stage) {
        if (response == null || response.length() < 3) {
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "邮件服务器在 " + stage + " 阶段返回空响应");
        }
        int code;
        try {
            code = Integer.parseInt(response.substring(0, 3));
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "邮件服务器在 " + stage + " 阶段返回异常协议响应");
        }
        if (code != expectedCode) {
            log.warn("SMTP unexpected status stage={} expected={} actual={}", stage, expectedCode, code);
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "邮件发送被 SMTP 服务器拒绝（阶段: " + stage + "）");
        }
    }

    private String sanitizeHeader(String value) {
        return value.replace("\r", "").replace("\n", "").trim();
    }
}
