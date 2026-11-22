package com.knowsphere.resource;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "resources")
public class ResourceEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "knowledge_base_id", nullable = false, updatable = false)
    private UUID knowledgeBaseId;

    @Column(name = "space_id", nullable = false, updatable = false)
    private UUID spaceId;

    @Enumerated(EnumType.STRING)
    @Column(name = "type", nullable = false, updatable = false, length = 32)
    private ResourceType type;

    @Column(name = "display_name", nullable = false, length = 200)
    private String displayName;

    @Column(name = "source_uri", length = 2048)
    private String sourceUri;

    @Column(name = "source_branch", length = 128)
    private String sourceBranch;

    @Column(name = "source_revision_hint", length = 128)
    private String sourceRevisionHint;

    @Column(name = "registration_mode", length = 32)
    private String registrationMode;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private ResourceStatus status;

    @Enumerated(EnumType.STRING)
    @Column(name = "agent_sync_status", nullable = false, length = 32)
    private AgentSyncStatus agentSyncStatus;

    @Column(name = "latest_version_id")
    private UUID latestVersionId;

    @Column(name = "created_by", nullable = false, updatable = false)
    private UUID createdBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "archived_at")
    private Instant archivedAt;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    protected ResourceEntity() {
    }

    public ResourceEntity(
            UUID id,
            UUID knowledgeBaseId,
            UUID spaceId,
            ResourceType type,
            String displayName,
            String sourceUri,
            String sourceBranch,
            String sourceRevisionHint,
            String registrationMode,
            ResourceStatus status,
            AgentSyncStatus agentSyncStatus,
            UUID latestVersionId,
            UUID createdBy,
            Instant createdAt,
            Instant updatedAt,
            Instant archivedAt,
            Instant deletedAt
    ) {
        this.id = id;
        this.knowledgeBaseId = knowledgeBaseId;
        this.spaceId = spaceId;
        this.type = type;
        this.displayName = displayName;
        this.sourceUri = sourceUri;
        this.sourceBranch = sourceBranch;
        this.sourceRevisionHint = sourceRevisionHint;
        this.registrationMode = registrationMode;
        this.status = status;
        this.agentSyncStatus = agentSyncStatus;
        this.latestVersionId = latestVersionId;
        this.createdBy = createdBy;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
        this.archivedAt = archivedAt;
        this.deletedAt = deletedAt;
    }

    public void attachLatestVersion(UUID versionId, String updatedDisplayName, Instant now) {
        this.latestVersionId = versionId;
        if (updatedDisplayName != null) {
            this.displayName = updatedDisplayName;
        }
        this.status = ResourceStatus.STORED;
        this.updatedAt = now;
    }

    public void updateMetadata(String newDisplayName, ResourceStatus newStatus, Instant now) {
        if (newDisplayName != null) {
            this.displayName = newDisplayName;
        }
        if (newStatus != null) {
            this.status = newStatus;
            if (newStatus == ResourceStatus.ARCHIVED) {
                if (this.archivedAt == null) {
                    this.archivedAt = now;
                }
            } else if (newStatus == ResourceStatus.STORED || newStatus == ResourceStatus.REGISTERED) {
                this.archivedAt = null;
            }
        }
        this.updatedAt = now;
    }

    public void markDeleted(Instant now) {
        this.status = ResourceStatus.DELETED;
        this.deletedAt = now;
        this.updatedAt = now;
    }

    public UUID getId() {
        return id;
    }

    public UUID getKnowledgeBaseId() {
        return knowledgeBaseId;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public ResourceType getType() {
        return type;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getSourceUri() {
        return sourceUri;
    }

    public String getSourceBranch() {
        return sourceBranch;
    }

    public String getSourceRevisionHint() {
        return sourceRevisionHint;
    }

    public String getRegistrationMode() {
        return registrationMode;
    }

    public ResourceStatus getStatus() {
        return status;
    }

    public AgentSyncStatus getAgentSyncStatus() {
        return agentSyncStatus;
    }

    public UUID getLatestVersionId() {
        return latestVersionId;
    }

    public UUID getCreatedBy() {
        return createdBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getArchivedAt() {
        return archivedAt;
    }

    public Instant getDeletedAt() {
        return deletedAt;
    }
}
