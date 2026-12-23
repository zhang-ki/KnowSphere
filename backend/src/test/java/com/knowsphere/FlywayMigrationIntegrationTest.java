package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest
@ActiveProfiles("test")
class FlywayMigrationIntegrationTest {

    @Autowired
    private Flyway flyway;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void flywayAppliesV1ThroughV11AndCreatesOnlyKnowSpherePlatformTables() {
        assertThat(flyway.info().current()).isNotNull();
        assertThat(flyway.info().current().getVersion().getVersion()).isEqualTo("11");

        List<String> taskResultColumns = jdbcTemplate.queryForList(
                "SELECT LOWER(column_name) FROM information_schema.columns WHERE LOWER(table_schema) = 'public' AND LOWER(table_name) = 'task_results'",
                String.class
        );
        assertThat(taskResultColumns).contains("tool_traces_json", "intent_trace_json");

        List<String> tables = jdbcTemplate.queryForList(
                "SELECT LOWER(table_name) FROM information_schema.tables WHERE LOWER(table_schema) = 'public'",
                String.class
        );

        assertThat(tables).contains(
                "flyway_schema_history",
                "users",
                "organizations",
                "organization_members",
                "spaces",
                "space_members",
                "idempotency_records",
                "audit_events",
                "knowledge_bases",
                "resources",
                "resource_versions",
                "sessions",
                "tasks",
                "task_knowledge_bases",
                "task_events",
                "task_results",
                "result_references",
                "outbox_messages",
                "inbox_receipts",
                "user_credentials",
                "email_verification_codes",
                "auth_sessions",
                "organization_invitations"
        );
        assertThat(tables).doesNotContain(
                "documents",
                "chunks",
                "embeddings",
                "entities",
                "relations",
                "evidence_graph"
        );
    }

    @Test
    void databaseConstraintsEnforceUniquePersonalSpaceAndTypeConsistency() {
        UUID userId = UUID.randomUUID();
        Timestamp now = Timestamp.from(Instant.now());
        jdbcTemplate.update(
                "INSERT INTO users (id, external_subject, display_name, email, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                userId, "oidc|constraint-check-" + userId, "Constraint User", null, "ACTIVE", now, now
        );

        UUID orgId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO organizations (id, name, slug, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                orgId, "Constraint Org", "constraint-org-" + orgId.toString().substring(0, 8), "ACTIVE", userId, now, now
        );

        // PERSONAL space cannot specify organization_id
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO spaces (id, name, type, owner_user_id, organization_id, personal_owner_user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), "Bad Personal", "PERSONAL", userId, orgId, userId, "ACTIVE", now, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        // TEAM space cannot omit organization_id
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO spaces (id, name, type, owner_user_id, organization_id, personal_owner_user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), "Bad Team", "TEAM", userId, null, null, "ACTIVE", now, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        // At most one PERSONAL space per user
        jdbcTemplate.update(
                "INSERT INTO spaces (id, name, type, owner_user_id, organization_id, personal_owner_user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), "Personal 1", "PERSONAL", userId, null, userId, "ACTIVE", now, now
        );
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO spaces (id, name, type, owner_user_id, organization_id, personal_owner_user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), "Personal 2", "PERSONAL", userId, null, userId, "ACTIVE", now, now
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void databaseConstraintsEnforceV2ResourceSourceConsistencyAndVersionUniqueness() {
        UUID userId = UUID.randomUUID();
        Timestamp now = Timestamp.from(Instant.now());
        jdbcTemplate.update(
                "INSERT INTO users (id, external_subject, display_name, email, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                userId, "oidc|v2-constraint-" + userId, "V2 Constraint User", null, "ACTIVE", now, now
        );

        UUID spaceId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO spaces (id, name, type, owner_user_id, organization_id, personal_owner_user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                spaceId, "V2 Space", "PERSONAL", userId, null, userId, "ACTIVE", now, now
        );

        UUID kbId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO knowledge_bases (id, space_id, name, description, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                kbId, spaceId, "V2 KB", null, "ACTIVE", userId, now, now
        );

        // FILE resource cannot carry source_uri
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO resources (id, knowledge_base_id, space_id, type, display_name, source_uri, registration_mode, status, agent_sync_status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), kbId, spaceId, "FILE", "bad.pdf", "https://example.org", null, "STORED", "SYNC_PENDING_CONTRACT", userId, now, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        UUID fileResourceId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO resources (id, knowledge_base_id, space_id, type, display_name, source_uri, registration_mode, status, agent_sync_status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                fileResourceId, kbId, spaceId, "FILE", "good.pdf", null, null, "STORED", "SYNC_PENDING_CONTRACT", userId, now, now
        );

        String checksum = "a".repeat(64);
        String objKey1 = "spaces/" + spaceId + "/kbs/" + kbId + "/resources/" + fileResourceId + "/v1/" + UUID.randomUUID();
        String objKey2 = "spaces/" + spaceId + "/kbs/" + kbId + "/resources/" + fileResourceId + "/v1/" + UUID.randomUUID();

        jdbcTemplate.update(
                "INSERT INTO resource_versions (id, resource_id, version_no, source_revision, object_key, file_name, media_type, size_bytes, checksum_sha256, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), fileResourceId, 1, null, objKey1, "good.pdf", "application/pdf", 128L, checksum, "STORED", userId, now
        );

        // Duplicate (resource_id, version_no) rejected
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO resource_versions (id, resource_id, version_no, source_revision, object_key, file_name, media_type, size_bytes, checksum_sha256, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), fileResourceId, 1, null, objKey2, "good2.pdf", "application/pdf", 128L, checksum, "STORED", userId, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Invalid checksum length rejected
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO resource_versions (id, resource_id, version_no, source_revision, object_key, file_name, media_type, size_bytes, checksum_sha256, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), fileResourceId, 2, null, objKey2, "good2.pdf", "application/pdf", 128L, "short-hash", "STORED", userId, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        // V6: GIT_REPOSITORY with KW_SYNCED + SYNC_PENDING + valid source_ref_kind succeeds
        jdbcTemplate.update(
                "INSERT INTO resources (id, knowledge_base_id, space_id, type, display_name, source_uri, source_ref_kind, source_ref_name, source_is_private, registration_mode, status, agent_sync_status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), kbId, spaceId, "GIT_REPOSITORY", "Synced GitHub Repo", "https://github.com/org/repo", "branch", "main", false, "KW_SYNCED", "REGISTERED", "SYNC_PENDING", userId, now, now
        );

        // V6: Invalid source_ref_kind rejected
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO resources (id, knowledge_base_id, space_id, type, display_name, source_uri, source_ref_kind, registration_mode, status, agent_sync_status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), kbId, spaceId, "GIT_REPOSITORY", "Bad RefKind", "https://github.com/org/repo2", "invalid", "KW_SYNCED", "REGISTERED", "SYNC_PENDING", userId, now, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        // V6: WEB_PAGE cannot use KW_SYNCED registration_mode with NOT_APPLICABLE
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO resources (id, knowledge_base_id, space_id, type, display_name, source_uri, registration_mode, status, agent_sync_status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), kbId, spaceId, "WEB_PAGE", "Bad Web Sync", "https://example.org/doc", "KW_SYNCED", "REGISTERED", "NOT_APPLICABLE", userId, now, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        // V10: Invalid sync_stage rejected
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO resources (id, knowledge_base_id, space_id, type, display_name, source_uri, registration_mode, status, agent_sync_status, sync_stage, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), kbId, spaceId, "FILE", "bad-stage.md", null, null, "STORED", "SYNC_PENDING", "INVALID_STAGE", userId, now, now
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void databaseConstraintsEnforceV3TaskTerminalInvariantsAndEventSeqAndInboxUniqueness() {
        UUID userId = UUID.randomUUID();
        Timestamp now = Timestamp.from(Instant.now());
        jdbcTemplate.update(
                "INSERT INTO users (id, external_subject, display_name, email, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                userId, "oidc|v3-constraint-" + userId, "V3 Constraint User", null, "ACTIVE", now, now
        );

        UUID spaceId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO spaces (id, name, type, owner_user_id, organization_id, personal_owner_user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                spaceId, "V3 Space", "PERSONAL", userId, null, userId, "ACTIVE", now, now
        );

        UUID taskId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO tasks (id, space_id, session_id, submitted_by, operation, knowledge_base_ids_json, input_question, input_focus_hints_json, status, execution_mode, correlation_id, cancel_requested, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                taskId, spaceId, null, userId, "QNA", "[]", "question?", "[]", "QUEUED", "FAKE_AGENT_MOCK", UUID.randomUUID(), false, now, now
        );

        // SUCCEEDED task without finished_at violates chk_tasks_terminal_state
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO tasks (id, space_id, session_id, submitted_by, operation, knowledge_base_ids_json, input_question, input_focus_hints_json, status, execution_mode, correlation_id, cancel_requested, created_at, updated_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), spaceId, null, userId, "QNA", "[]", "question?", "[]", "SUCCEEDED", "FAKE_AGENT_MOCK", UUID.randomUUID(), false, now, now, null
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Duplicate (task_id, event_seq) in task_events rejected
        jdbcTemplate.update(
                "INSERT INTO task_events (id, task_id, event_seq, event_id, sse_event_type, domain_event_type, status, payload_json, source, dedupe_key, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), taskId, 1L, "evt_0001", "task.snapshot", "TASK_CREATED", "QUEUED", "{}", "test", "dedupe-1-" + taskId, now
        );
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO task_events (id, task_id, event_seq, event_id, sse_event_type, domain_event_type, status, payload_json, source, dedupe_key, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), taskId, 1L, "evt_0002", "task.status", "TASK_DISPATCHED", "DISPATCHED", "{}", "test", "dedupe-2-" + taskId, now
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Duplicate (consumer_name, message_id) in inbox_receipts rejected
        jdbcTemplate.update(
                "INSERT INTO inbox_receipts (id, consumer_name, message_id, dedupe_key, task_id, event_type, outcome, received_at, processed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), "consumer.a", "msg-1", "consumer.a:msg-1", taskId, "TASK_DISPATCHED", "PROCESSED", now, now
        );
        assertThatThrownBy(() -> jdbcTemplate.update(
                "INSERT INTO inbox_receipts (id, consumer_name, message_id, dedupe_key, task_id, event_type, outcome, received_at, processed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), "consumer.a", "msg-1", "consumer.a:msg-1-alt", taskId, "TASK_DISPATCHED", "PROCESSED", now, now
        )).isInstanceOf(DataIntegrityViolationException.class);
    }
}
