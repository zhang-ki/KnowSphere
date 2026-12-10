package com.knowsphere.session;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "sessions")
public class SessionEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "space_id", nullable = false, updatable = false)
    private UUID spaceId;

    @Column(name = "owner_user_id", nullable = false, updatable = false)
    private UUID ownerUserId;

    @Column(name = "title", nullable = false, length = 200)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private SessionStatus status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "context_summary", length = 4000)
    private String contextSummary;

    @Column(name = "summary_covered_until")
    private Instant summaryCoveredUntil;

    @Column(name = "summary_covered_turns", nullable = false)
    private int summaryCoveredTurns;

    protected SessionEntity() {
    }

    public SessionEntity(
            UUID id,
            UUID spaceId,
            UUID ownerUserId,
            String title,
            SessionStatus status,
            Instant createdAt,
            Instant updatedAt
    ) {
        this.id = id;
        this.spaceId = spaceId;
        this.ownerUserId = ownerUserId;
        this.title = title;
        this.status = status;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }

    public void touch(Instant now) {
        this.updatedAt = now;
    }

    public void updateMetadata(String newTitle, SessionStatus newStatus, Instant now) {
        if (newTitle != null) {
            this.title = newTitle;
        }
        if (newStatus != null) {
            this.status = newStatus;
        }
        this.updatedAt = now == null ? Instant.now() : now;
    }

    public void updateContextSummary(String summary, Instant coveredUntil, int coveredTurns, Instant now) {
        this.contextSummary = summary;
        this.summaryCoveredUntil = coveredUntil;
        this.summaryCoveredTurns = Math.max(this.summaryCoveredTurns, coveredTurns);
        if (now != null) {
            this.updatedAt = now;
        }
    }

    public String getContextSummary() {
        return contextSummary;
    }

    public Instant getSummaryCoveredUntil() {
        return summaryCoveredUntil;
    }

    public int getSummaryCoveredTurns() {
        return summaryCoveredTurns;
    }

    public UUID getId() {
        return id;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public UUID getOwnerUserId() {
        return ownerUserId;
    }

    public String getTitle() {
        return title;
    }

    public SessionStatus getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
