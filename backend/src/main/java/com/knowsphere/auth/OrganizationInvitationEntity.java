package com.knowsphere.auth;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "organization_invitations")
public class OrganizationInvitationEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "organization_id", nullable = false)
    private UUID organizationId;

    @Column(name = "space_id")
    private UUID spaceId;

    @Column(name = "email_normalized", nullable = false, length = 255)
    private String emailNormalized;

    @Column(name = "org_role", nullable = false, length = 32)
    private String orgRole;

    @Column(name = "space_role", length = 32)
    private String spaceRole;

    @Column(name = "invited_by", nullable = false)
    private UUID invitedBy;

    @Column(name = "status", nullable = false, length = 32)
    private String status;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "accepted_at")
    private Instant acceptedAt;

    protected OrganizationInvitationEntity() {
    }

    public OrganizationInvitationEntity(
            UUID id,
            UUID organizationId,
            UUID spaceId,
            String emailNormalized,
            String orgRole,
            String spaceRole,
            UUID invitedBy,
            String status,
            Instant createdAt
    ) {
        this.id = id;
        this.organizationId = organizationId;
        this.spaceId = spaceId;
        this.emailNormalized = emailNormalized;
        this.orgRole = orgRole;
        this.spaceRole = spaceRole;
        this.invitedBy = invitedBy;
        this.status = status;
        this.createdAt = createdAt;
    }

    public UUID getId() {
        return id;
    }

    public UUID getOrganizationId() {
        return organizationId;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public String getEmailNormalized() {
        return emailNormalized;
    }

    public String getOrgRole() {
        return orgRole;
    }

    public String getSpaceRole() {
        return spaceRole;
    }

    public UUID getInvitedBy() {
        return invitedBy;
    }

    public String getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getAcceptedAt() {
        return acceptedAt;
    }

    public void markAccepted(Instant now) {
        this.status = "ACCEPTED";
        this.acceptedAt = now;
    }
}
