package com.knowsphere.space;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "space_members")
public class SpaceMemberEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "space_id", nullable = false)
    private UUID spaceId;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(name = "role", nullable = false, length = 32)
    private SpaceRole role;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private MembershipStatus status;

    @Column(name = "invited_by")
    private UUID invitedBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected SpaceMemberEntity() {
    }

    public SpaceMemberEntity(
            UUID id,
            UUID spaceId,
            UUID userId,
            SpaceRole role,
            MembershipStatus status,
            UUID invitedBy,
            Instant createdAt,
            Instant updatedAt
    ) {
        this.id = id;
        this.spaceId = spaceId;
        this.userId = userId;
        this.role = role;
        this.status = status;
        this.invitedBy = invitedBy;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }

    public UUID getId() {
        return id;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public UUID getUserId() {
        return userId;
    }

    public SpaceRole getRole() {
        return role;
    }

    public MembershipStatus getStatus() {
        return status;
    }

    public UUID getInvitedBy() {
        return invitedBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void reactivate(SpaceRole role, UUID invitedBy, Instant now) {
        this.role = role;
        this.status = MembershipStatus.ACTIVE;
        this.invitedBy = invitedBy;
        this.updatedAt = now;
    }

    public void update(SpaceRole role, MembershipStatus status, Instant now) {
        if (role != null) {
            this.role = role;
        }
        if (status != null) {
            this.status = status;
        }
        this.updatedAt = now;
    }
}
