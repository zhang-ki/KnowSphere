package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.agent.FakeAgentPort;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.UserRepository;
import com.knowsphere.messaging.KnowSphereMessagingProperties;
import com.knowsphere.messaging.MessagingHealthIndicator;
import com.knowsphere.messaging.MessagingMetrics;
import com.knowsphere.messaging.OutboxDeadLetterReplayService;
import com.knowsphere.messaging.OutboxRelayService;
import com.knowsphere.messaging.OutboxTransportPort;
import com.knowsphere.messaging.PlatformMessageEnvelope;
import com.knowsphere.messaging.PublishResult;
import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxMessageRepository;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.outbox.OutboxStatus;
import com.knowsphere.resource.ResourceObjectContent;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskService;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.MapPropertySource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"local", "test"})
@ExtendWith(OutputCaptureExtension.class)
class B09ObservabilityAndRecoveryTest {

    @TempDir
    static Path tempStorageRoot;

    @DynamicPropertySource
    static void overrideStorageRoot(DynamicPropertyRegistry registry) {
        registry.add("knowsphere.storage.local-root", () -> tempStorageRoot.toAbsolutePath().toString());
    }

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private OutboxService outboxService;

    @Autowired
    private OutboxMessageRepository outboxMessageRepository;

    @Autowired
    private OutboxDeadLetterReplayService outboxDeadLetterReplayService;

    @Autowired
    private TaskLifecycleService taskLifecycleService;

    @Autowired
    private FakeAgentPort fakeAgentPort;

    @Autowired
    private MessagingHealthIndicator messagingHealthIndicator;

    @Test
    void mqDownDeadLettersOutboxThenAuditedReplayRecoversTaskToSucceeded() throws Exception {
        String sub = "oidc|b09-dlq-" + UUID.randomUUID();
        UUID spaceId = UUID.fromString(objectMapper.readTree(
                restTemplate.exchange("/api/v1/me", HttpMethod.GET, headersEntity(sub, null, null), String.class).getBody()
        ).path("personalSpaceId").asText());

        HttpHeaders jsonHeaders = new HttpHeaders();
        jsonHeaders.set("X-Dev-User-Subject", sub);
        jsonHeaders.setContentType(MediaType.APPLICATION_JSON);
        UUID kbId = UUID.fromString(objectMapper.readTree(
                restTemplate.postForEntity("/api/v1/spaces/" + spaceId + "/knowledge-bases",
                        new HttpEntity<>("{\"name\":\"DLQ Recovery KB\"}", jsonHeaders), String.class).getBody()
        ).path("id").asText());

        ResponseEntity<String> taskRes = restTemplate.postForEntity(
                "/api/v1/tasks",
                new HttpEntity<>(objectMapper.writeValueAsString(Map.of(
                        "operation", "QNA",
                        "spaceId", spaceId.toString(),
                        "knowledgeBaseIds", List.of(kbId.toString()),
                        "input", Map.of("question", "Recover from broker outage?")
                )), jsonHeaders),
                String.class
        );
        assertThat(taskRes.getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        UUID taskId = UUID.fromString(objectMapper.readTree(taskRes.getBody()).path("id").asText());
        OutboxMessageEntity outbox = outboxService.findByAggregate("TASK", taskId).get(0);
        UUID outboxId = outbox.getId();

        // Simulate MQ outage: UNROUTABLE / NACK across maxAttempts -> DEAD_LETTERED
        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setEnabled(true);
        props.setTransport("in-memory");
        props.setBaseBackoff(Duration.ofSeconds(1));
        props.setMaxBackoff(Duration.ofSeconds(8));
        props.setBatchSize(10);

        AtomicReference<PublishResult.Outcome> brokerMode = new AtomicReference<>(PublishResult.Outcome.UNROUTABLE);
        OutboxTransportPort scriptedTransport = new OutboxTransportPort() {
            @Override
            public boolean isEnabled() {
                return true;
            }

            @Override
            public PublishResult publish(PlatformMessageEnvelope envelope) {
                return PublishResult.of(brokerMode.get(), "simulated-" + brokerMode.get());
            }
        };

        Instant[] clockNow = {Instant.now().truncatedTo(ChronoUnit.SECONDS).plusSeconds(2)};
        Clock mutableClock = new Clock() {
            @Override public ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(ZoneId zone) { return this; }
            @Override public Instant instant() { return clockNow[0]; }
        };

        MessagingMetrics metrics = new MessagingMetrics();
        OutboxRelayService relay = new OutboxRelayService(
                props, scriptedTransport, outboxMessageRepository, outboxService, taskLifecycleService, metrics, mutableClock
        ) {
            @Override
            protected List<OutboxMessageEntity> findDue(Instant now) {
                return super.findDue(now).stream().filter(m -> m.getId().equals(outboxId)).toList();
            }
        };

        for (int i = 0; i < outbox.getMaxAttempts(); i++) {
            relay.runOnce();
            clockNow[0] = clockNow[0].plusSeconds(10);
        }

        OutboxMessageEntity deadLettered = outboxMessageRepository.findById(outboxId).orElseThrow();
        assertThat(deadLettered.getStatus()).isEqualTo(OutboxStatus.DEAD_LETTERED);

        // Task must still be QUEUED (never falsely DISPATCHED)
        String taskStatusBeforeReplay = jdbcTemplate.queryForObject(
                "SELECT status FROM tasks WHERE id = ?", String.class, taskId
        );
        assertThat(taskStatusBeforeReplay).isEqualTo("QUEUED");

        // Actuator messaging health indicator reports DEAD_LETTERED backlog > 0
        @SuppressWarnings("unchecked")
        Map<String, Long> backlog = (Map<String, Long>) messagingHealthIndicator.health().getDetails().get("outboxBacklogByStatus");
        assertThat(backlog.get("DEAD_LETTERED")).isGreaterThanOrEqualTo(1L);

        // MQ comes back online; operator triggers audited DLQ replay
        brokerMode.set(PublishResult.Outcome.ACK);
        OutboxMessageEntity replayed = outboxDeadLetterReplayService.replay(
                outboxId, "ops-oncall", "RabbitMQ restored after local broker outage"
        );
        assertThat(replayed.getStatus()).isEqualTo(OutboxStatus.PENDING);
        assertThat(outboxDeadLetterReplayService.audit())
                .anySatisfy(a -> assertThat(a.targetId()).isEqualTo(outboxId.toString()));

        clockNow[0] = clockNow[0].plusSeconds(2);
        assertThat(relay.runOnce().confirmed()).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT status FROM tasks WHERE id = ?", String.class, taskId))
                .isEqualTo("DISPATCHED");

        // FakeAgentPort finishes execution
        fakeAgentPort.simulateRunningAndProgress(taskId);
        fakeAgentPort.simulateSuccessCompletion(taskId);

        ResponseEntity<String> finalTask = restTemplate.exchange(
                "/api/v1/tasks/" + taskId, HttpMethod.GET, headersEntity(sub, null, null), String.class
        );
        assertThat(finalTask.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(objectMapper.readTree(finalTask.getBody()).path("status").asText()).isEqualTo("SUCCEEDED");
    }

    @Test
    void correlationIdsPropagateAcrossLogsAuditAndOutboxWhileRedactingFileBodiesQuestionsSecretsAndObjectKeys(
            CapturedOutput output
    ) throws Exception {
        String sub = "oidc|b09-redact-" + UUID.randomUUID();
        String reqId = "req_b09_corr_" + UUID.randomUUID().toString().substring(0, 8);
        String traceId = "trc_b09_corr_" + UUID.randomUUID().toString().substring(0, 8);

        String fileBodySecret = "SECRET_FILE_BODY_DO_NOT_LOG_98765";
        String questionSecret = "CONFIDENTIAL_QUESTION_TEXT_DO_NOT_LOG_54321";
        String urlCredSecret = "supersecretpass999";

        ResponseEntity<String> meRes = restTemplate.exchange(
                "/api/v1/me", HttpMethod.GET, headersEntity(sub, reqId, traceId), String.class
        );
        assertThat(meRes.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(meRes.getHeaders().getFirst("X-Request-Id")).isEqualTo(reqId);
        assertThat(meRes.getHeaders().getFirst("X-Trace-Id")).isEqualTo(traceId);
        UUID spaceId = UUID.fromString(objectMapper.readTree(meRes.getBody()).path("personalSpaceId").asText());

        HttpHeaders jsonHeaders = new HttpHeaders();
        jsonHeaders.set("X-Dev-User-Subject", sub);
        jsonHeaders.set("X-Request-Id", reqId);
        jsonHeaders.set("X-Trace-Id", traceId);
        jsonHeaders.setContentType(MediaType.APPLICATION_JSON);

        UUID kbId = UUID.fromString(objectMapper.readTree(
                restTemplate.postForEntity("/api/v1/spaces/" + spaceId + "/knowledge-bases",
                        new HttpEntity<>("{\"name\":\"Redaction Check KB\"}", jsonHeaders), String.class).getBody()
        ).path("id").asText());

        // Upload file containing secret sentinel body
        HttpHeaders partHeaders = new HttpHeaders();
        partHeaders.setContentType(MediaType.TEXT_MARKDOWN);
        byte[] mdBytes = ("# Confidential\n" + fileBodySecret + "\n").getBytes(StandardCharsets.UTF_8);
        MultiValueMap<String, Object> multipart = new LinkedMultiValueMap<>();
        multipart.add("file", new HttpEntity<>(new ByteArrayResource(mdBytes) {
            @Override
            public String getFilename() {
                return "secret-doc.md";
            }
        }, partHeaders));
        HttpHeaders uploadHeaders = new HttpHeaders();
        uploadHeaders.set("X-Dev-User-Subject", sub);
        uploadHeaders.set("X-Request-Id", reqId);
        uploadHeaders.set("X-Trace-Id", traceId);
        uploadHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);

        ResponseEntity<String> uploadRes = restTemplate.postForEntity(
                "/api/v1/knowledge-bases/" + kbId + "/resources/upload",
                new HttpEntity<>(multipart, uploadHeaders),
                String.class
        );
        assertThat(uploadRes.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(uploadRes.getBody()).doesNotContain(fileBodySecret).doesNotContain("objectKey");

        // Attempt registering URL with embedded credential -> rejected 400 and never leaked
        ResponseEntity<String> badGitRes = restTemplate.postForEntity(
                "/api/v1/knowledge-bases/" + kbId + "/resources",
                new HttpEntity<>(objectMapper.writeValueAsString(Map.of(
                        "type", "GIT_REPOSITORY",
                        "displayName", "Credential Leak Check",
                        "source", Map.of("repositoryUrl", "https://alice:" + urlCredSecret + "@example.com/private.git")
                )), jsonHeaders),
                String.class
        );
        assertThat(badGitRes.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(badGitRes.getBody()).doesNotContain(urlCredSecret);

        // Create task with confidential question text
        ResponseEntity<String> taskRes = restTemplate.postForEntity(
                "/api/v1/tasks",
                new HttpEntity<>(objectMapper.writeValueAsString(Map.of(
                        "operation", "QNA",
                        "spaceId", spaceId.toString(),
                        "knowledgeBaseIds", List.of(kbId.toString()),
                        "input", Map.of("question", questionSecret)
                )), jsonHeaders),
                String.class
        );
        assertThat(taskRes.getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        UUID taskId = UUID.fromString(objectMapper.readTree(taskRes.getBody()).path("id").asText());

        // Verify correlation IDs propagated into audit_events and outbox_messages
        Integer auditCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM audit_events WHERE request_id = ? AND trace_id = ?",
                Integer.class, reqId, traceId
        );
        assertThat(auditCount).isGreaterThanOrEqualTo(3);

        OutboxMessageEntity outbox = outboxService.findByAggregate("TASK", taskId).get(0);
        assertThat(outbox.getTraceId()).isEqualTo(traceId);
        PlatformMessageEnvelope envelope = PlatformMessageEnvelope.from(outbox);
        assertThat(envelope.traceId()).isEqualTo(traceId);
        assertThat(envelope.opaquePayloadJson()).doesNotContain(questionSecret).doesNotContain(fileBodySecret);

        // Verify console logs contain requestId & traceId MDC tags and ZERO sensitive strings
        String logs = output.getAll();
        assertThat(logs).contains(reqId).contains(traceId);
        assertThat(logs).doesNotContain(fileBodySecret);
        assertThat(logs).doesNotContain(questionSecret);
        assertThat(logs).doesNotContain(urlCredSecret);
        assertThat(logs).doesNotContain(tempStorageRoot.toString());
    }

    @Test
    void applicationRestartAndDatabasePlusStorageBackupRestorePreservesAllStateAndBytes(@TempDir Path workDir)
            throws Exception {
        Path dbDir = workDir.resolve("db");
        Path storageDir = workDir.resolve("storage");
        Path backupDir = workDir.resolve("backup");
        Files.createDirectories(dbDir);
        Files.createDirectories(storageDir);

        String dbUrl = "jdbc:h2:file:" + dbDir.resolve("knowsphere").toAbsolutePath()
                + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH";

        String sub = "oidc|b09-backup-" + UUID.randomUUID();
        byte[] originalPdf = "%PDF-1.4\nKnowSphere Backup Restore Integrity Payload 2026\n%%EOF\n"
                .getBytes(StandardCharsets.UTF_8);

        UUID spaceId;
        UUID kbId;
        UUID resourceId;
        UUID versionId;
        UUID taskId;

        Map<String, Object> instance1Props = Map.ofEntries(
                Map.entry("server.port", 0),
                Map.entry("spring.datasource.url", dbUrl),
                Map.entry("spring.datasource.username", "sa"),
                Map.entry("spring.datasource.password", ""),
                Map.entry("spring.datasource.driver-class-name", "org.h2.Driver"),
                Map.entry("spring.jpa.hibernate.ddl-auto", "validate"),
                Map.entry("spring.flyway.enabled", true),
                Map.entry("knowsphere.storage.provider", "local"),
                Map.entry("knowsphere.storage.local-root", storageDir.toAbsolutePath().toString()),
                Map.entry("knowsphere.agent.mode", "fake"),
                Map.entry("knowsphere.agent.auto-simulate-on-create", false)
        );

        // 1. Start Instance #1 against file-backed DB & local storage
        try (ConfigurableApplicationContext ctx1 = new SpringApplicationBuilder(KnowSphereApplication.class)
                .web(WebApplicationType.SERVLET)
                .profiles("local")
                .initializers(ctx -> ctx.getEnvironment().getPropertySources()
                        .addFirst(new MapPropertySource("b09RestartProps", instance1Props)))
                .run()) {
            int port1 = Integer.parseInt(ctx1.getEnvironment().getProperty("local.server.port"));
            TestRestTemplate client1 = new TestRestTemplate();

            ResponseEntity<String> meRes = client1.exchange(
                    "http://127.0.0.1:" + port1 + "/api/v1/me",
                    HttpMethod.GET, headersEntity(sub, null, null), String.class
            );
            assertThat(meRes.getStatusCode()).isEqualTo(HttpStatus.OK);
            spaceId = UUID.fromString(objectMapper.readTree(meRes.getBody()).path("personalSpaceId").asText());

            HttpHeaders jsonHeaders = new HttpHeaders();
            jsonHeaders.set("X-Dev-User-Subject", sub);
            jsonHeaders.setContentType(MediaType.APPLICATION_JSON);
            kbId = UUID.fromString(objectMapper.readTree(
                    client1.postForEntity("http://127.0.0.1:" + port1 + "/api/v1/spaces/" + spaceId + "/knowledge-bases",
                            new HttpEntity<>("{\"name\":\"Backup Test KB\"}", jsonHeaders), String.class).getBody()
            ).path("id").asText());

            HttpHeaders partHeaders = new HttpHeaders();
            partHeaders.setContentType(MediaType.APPLICATION_PDF);
            MultiValueMap<String, Object> multipart = new LinkedMultiValueMap<>();
            multipart.add("file", new HttpEntity<>(new ByteArrayResource(originalPdf) {
                @Override
                public String getFilename() {
                    return "backup-spec.pdf";
                }
            }, partHeaders));
            HttpHeaders uploadHeaders = new HttpHeaders();
            uploadHeaders.set("X-Dev-User-Subject", sub);
            uploadHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
            JsonNode uploadJson = objectMapper.readTree(client1.postForEntity(
                    "http://127.0.0.1:" + port1 + "/api/v1/knowledge-bases/" + kbId + "/resources/upload",
                    new HttpEntity<>(multipart, uploadHeaders), String.class
            ).getBody());
            resourceId = UUID.fromString(uploadJson.path("id").asText());
            versionId = UUID.fromString(uploadJson.path("latestVersion").path("id").asText());
            try (var filesStream = Files.walk(storageDir)) {
                assertThat(filesStream.filter(Files::isRegularFile).count()).isEqualTo(1L);
            }

            JsonNode taskJson = objectMapper.readTree(client1.postForEntity(
                    "http://127.0.0.1:" + port1 + "/api/v1/tasks",
                    new HttpEntity<>(objectMapper.writeValueAsString(Map.of(
                            "operation", "QNA",
                            "spaceId", spaceId.toString(),
                            "knowledgeBaseIds", List.of(kbId.toString()),
                            "input", Map.of("question", "Backup recovery verification?")
                    )), jsonHeaders),
                    String.class
            ).getBody());
            taskId = UUID.fromString(taskJson.path("id").asText());

            OutboxService obs1 = ctx1.getBean(OutboxService.class);
            UUID outboxId = obs1.findByAggregate("TASK", taskId).get(0).getId();
            ctx1.getBean(FakeAgentPort.class).simulateFullSuccessLifecycle(taskId, outboxId);
        }

        // 2. Backup DB + storage directories, then wipe live directories to simulate disaster, then restore
        copyDirectory(dbDir, backupDir.resolve("db"));
        copyDirectory(storageDir, backupDir.resolve("storage"));
        deleteDirectoryContents(dbDir);
        deleteDirectoryContents(storageDir);
        assertThat(Files.list(storageDir)).isEmpty();

        copyDirectory(backupDir.resolve("db"), dbDir);
        copyDirectory(backupDir.resolve("storage"), storageDir);

        // 3. Restart Instance #2 on restored DB & restored storage and verify complete recovery
        try (ConfigurableApplicationContext ctx2 = new SpringApplicationBuilder(KnowSphereApplication.class)
                .web(WebApplicationType.SERVLET)
                .profiles("local")
                .initializers(ctx -> ctx.getEnvironment().getPropertySources()
                        .addFirst(new MapPropertySource("b09RestartProps", instance1Props)))
                .run()) {
            int port2 = Integer.parseInt(ctx2.getEnvironment().getProperty("local.server.port"));
            TestRestTemplate client2 = new TestRestTemplate();

            ResponseEntity<String> resCheck = client2.exchange(
                    "http://127.0.0.1:" + port2 + "/api/v1/resources/" + resourceId,
                    HttpMethod.GET, headersEntity(sub, null, null), String.class
            );
            assertThat(resCheck.getStatusCode()).isEqualTo(HttpStatus.OK);
            assertThat(objectMapper.readTree(resCheck.getBody()).path("latestVersion").path("id").asText())
                    .isEqualTo(versionId.toString());

            ResponseEntity<String> resultCheck = client2.exchange(
                    "http://127.0.0.1:" + port2 + "/api/v1/tasks/" + taskId + "/result",
                    HttpMethod.GET, headersEntity(sub, null, null), String.class
            );
            assertThat(resultCheck.getStatusCode()).isEqualTo(HttpStatus.OK);
            JsonNode resultJson = objectMapper.readTree(resultCheck.getBody());
            assertThat(resultJson.path("executionMode").asText()).isEqualTo("FAKE_AGENT_MOCK");
            assertThat(resultJson.path("isMockResult").asBoolean()).isTrue();
            UUID refId = UUID.fromString(resultJson.path("references").get(0).path("id").asText());

            ActorPrincipal actor = ActorPrincipal.from(
                    ctx2.getBean(UserRepository.class).findByExternalSubject(sub).orElseThrow()
            );
            try (ResourceObjectContent restoredContent =
                         ctx2.getBean(TaskService.class).loadReferencedResourceContent(actor, taskId, refId)) {
                assertThat(restoredContent.content().readAllBytes()).isEqualTo(originalPdf);
            }
        }
    }

    private HttpEntity<Void> headersEntity(String subject, String requestId, String traceId) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Dev-User-Subject", subject);
        if (requestId != null) {
            headers.set("X-Request-Id", requestId);
        }
        if (traceId != null) {
            headers.set("X-Trace-Id", traceId);
        }
        return new HttpEntity<>(headers);
    }

    private static void copyDirectory(Path source, Path target) throws IOException {
        Files.createDirectories(target);
        Files.walkFileTree(source, new SimpleFileVisitor<>() {
            @Override
            public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) throws IOException {
                Files.createDirectories(target.resolve(source.relativize(dir)));
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) throws IOException {
                Files.copy(file, target.resolve(source.relativize(file)));
                return FileVisitResult.CONTINUE;
            }
        });
    }

    private static void deleteDirectoryContents(Path dir) throws IOException {
        if (!Files.exists(dir)) {
            return;
        }
        Files.walkFileTree(dir, new SimpleFileVisitor<>() {
            @Override
            public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) throws IOException {
                Files.delete(file);
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult postVisitDirectory(Path subDir, IOException exc) throws IOException {
                if (!subDir.equals(dir)) {
                    Files.delete(subDir);
                }
                return FileVisitResult.CONTINUE;
            }
        });
    }
}
