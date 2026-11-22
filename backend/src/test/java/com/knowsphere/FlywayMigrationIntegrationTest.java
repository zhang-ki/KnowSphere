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
    void flywayAppliesV1AndCreatesOnlyKnowSpherePlatformTables() {
        assertThat(flyway.info().current()).isNotNull();
        assertThat(flyway.info().current().getVersion().getVersion()).isEqualTo("1");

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
                "audit_events"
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
}
