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
@Table(name = "spaces")
public class SpaceEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "name", nullable = false, length = 120)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(name = "type", nullable = false, length = 32)
    private SpaceType type;

    @Column(name = "owner_user_id", nullable = false)
    private UUID ownerUserId;

    @Column(name = "organization_id")
    private UUID organizationId;

    @Column(name = "personal_owner_user_id", unique = true)
    private UUID personalOwnerUserId;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private SpaceStatus status;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected SpaceEntity() {
    }

    public SpaceEntity(
            UUID id,
            String name,
            SpaceType type,
            UUID ownerUserId,
            UUID organizationId,
            UUID personalOwnerUserId,
            SpaceStatus status,
            Instant createdAt,
            Instant updatedAt
    ) {
        this.id = id;
        this.name = name;
        this.type = type;
        this.ownerUserId = ownerUserId;
        this.organizationId = organizationId;
        this.personalOwnerUserId = personalOwnerUserId;
        this.status = status;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }

    public UUID getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public SpaceType getType() {
        return type;
    }

    public UUID getOwnerUserId() {
        return ownerUserId;
    }

    public UUID getOrganizationId() {
        return organizationId;
    }

    public UUID getPersonalOwnerUserId() {
        return personalOwnerUserId;
    }

    public SpaceStatus getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void update(String name, SpaceStatus status, Instant updatedAt) {
        if (name != null) {
            this.name = name;
        }
        if (status != null) {
            this.status = status;
        }
        this.updatedAt = updatedAt;
    }
}
