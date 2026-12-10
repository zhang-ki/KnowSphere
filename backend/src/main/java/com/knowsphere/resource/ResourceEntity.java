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

    public static final String REGISTRATION_MODE_METADATA_ONLY = "METADATA_ONLY";
    public static final String REGISTRATION_MODE_KW_SYNCED = "KW_SYNCED";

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

    @Column(name = "source_ref_kind", length = 32)
    private String sourceRefKind;

    @Column(name = "source_ref_name", length = 256)
    private String sourceRefName;

    @Column(name = "source_is_private")
    private Boolean sourceIsPrivate;

    @Column(name = "external_source_id", length = 128)
    private String externalSourceId;

    @Column(name = "last_synced_commit_sha", length = 64)
    private String lastSyncedCommitSha;

    @Column(name = "last_synced_at")
    private Instant lastSyncedAt;

    @Column(name = "pending_kw_job_id", length = 128)
    private String pendingKwJobId;

    @Column(name = "pending_kw_commit_sha", length = 64)
    private String pendingKwCommitSha;

    @Column(name = "registration_mode", length = 32)
    private String registrationMode;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private ResourceStatus status;

    @Enumerated(EnumType.STRING)
    @Column(name = "agent_sync_status", nullable = false, length = 32)
    private AgentSyncStatus agentSyncStatus;

    @Enumerated(EnumType.STRING)
    @Column(name = "sync_stage", length = 32)
    private ResourceSyncStage syncStage;

    @Column(name = "last_sync_error", length = 500)
    private String lastSyncError;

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
        this(
                id,
                knowledgeBaseId,
                spaceId,
                type,
                displayName,
                sourceUri,
                sourceBranch,
                sourceRevisionHint,
                null,
                null,
                null,
                null,
                null,
                null,
                registrationMode,
                status,
                agentSyncStatus,
                latestVersionId,
                createdBy,
                createdAt,
                updatedAt,
                archivedAt,
                deletedAt
        );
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
            String sourceRefKind,
            String sourceRefName,
            Boolean sourceIsPrivate,
            String externalSourceId,
            String lastSyncedCommitSha,
            Instant lastSyncedAt,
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
        this.sourceRefKind = sourceRefKind;
        this.sourceRefName = sourceRefName;
        this.sourceIsPrivate = sourceIsPrivate;
        this.externalSourceId = externalSourceId;
        this.lastSyncedCommitSha = lastSyncedCommitSha;
        this.lastSyncedAt = lastSyncedAt;
        this.registrationMode = registrationMode;
        this.status = status;
        this.agentSyncStatus = agentSyncStatus;
        this.syncStage = agentSyncStatus == AgentSyncStatus.SYNC_PENDING
                ? ResourceSyncStage.QUEUED
                : null;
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
        clearPendingKwSync();
    }

    public void markSyncPending(String kwSourceId, String refKind, String refName, Instant now) {
        clearPendingKwSync();
        if (kwSourceId != null && !kwSourceId.isBlank()) {
            this.externalSourceId = kwSourceId.trim();
        }
        if (refKind != null && !refKind.isBlank()) {
            this.sourceRefKind = refKind.trim();
        }
        if (refName != null && !refName.isBlank()) {
            this.sourceRefName = refName.trim();
            if ("branch".equals(this.sourceRefKind) && refName.trim().length() <= 128) {
                this.sourceBranch = refName.trim();
            }
        }
        if (this.type == ResourceType.GIT_REPOSITORY) {
            this.registrationMode = REGISTRATION_MODE_KW_SYNCED;
        }
        this.agentSyncStatus = AgentSyncStatus.SYNC_PENDING;
        this.syncStage = ResourceSyncStage.QUEUED;
        this.lastSyncError = null;
        this.updatedAt = now;
    }

    public void markKwJobPending(
            String jobId, String kwSourceId, String commitSha, String refKind, String refName, Instant now
    ) {
        markKwJobPending(jobId, kwSourceId, commitSha, refKind, refName, ResourceSyncStage.QUEUED, now);
    }

    public void markKwJobPending(
            String jobId,
            String kwSourceId,
            String commitSha,
            String refKind,
            String refName,
            ResourceSyncStage stage,
            Instant now
    ) {
        markSyncPending(kwSourceId, refKind, refName, now);
        this.pendingKwJobId = jobId;
        this.syncStage = stage != null ? stage : ResourceSyncStage.QUEUED;
        if (commitSha != null && !commitSha.isBlank()) {
            String cleanSha = commitSha.trim();
            this.pendingKwCommitSha = cleanSha.substring(0, Math.min(64, cleanSha.length()));
        }
    }

    public boolean markSyncStage(ResourceSyncStage stage, Instant now) {
        if (stage == null
                || this.status == ResourceStatus.DELETED
                || this.agentSyncStatus != AgentSyncStatus.SYNC_PENDING) {
            return false;
        }
        if (this.syncStage == stage) {
            return false;
        }
        this.syncStage = stage;
        this.updatedAt = now == null ? Instant.now() : now;
        return true;
    }

    private void clearPendingKwSync() {
        this.pendingKwJobId = null;
        this.pendingKwCommitSha = null;
        this.syncStage = null;
    }

    public void markSynced(
            String kwSourceId,
            String commitSha,
            String refKind,
            String refName,
            Instant syncedAt
    ) {
        clearPendingKwSync();
        Instant effective = syncedAt == null ? Instant.now() : syncedAt;
        if (kwSourceId != null && !kwSourceId.isBlank()) {
            this.externalSourceId = kwSourceId.trim();
        }
        if (commitSha != null && !commitSha.isBlank()) {
            String cleanSha = commitSha.trim();
            this.lastSyncedCommitSha = cleanSha.length() <= 64 ? cleanSha : cleanSha.substring(0, 64);
        }
        if (refKind != null && !refKind.isBlank()) {
            this.sourceRefKind = refKind.trim();
        }
        if (refName != null && !refName.isBlank()) {
            this.sourceRefName = refName.trim();
            if ("branch".equals(this.sourceRefKind) && refName.trim().length() <= 128) {
                this.sourceBranch = refName.trim();
            }
        }
        if (this.type == ResourceType.GIT_REPOSITORY) {
            this.registrationMode = REGISTRATION_MODE_KW_SYNCED;
        }
        this.agentSyncStatus = AgentSyncStatus.SYNCED;
        this.lastSyncError = null;
        this.lastSyncedAt = effective;
        this.updatedAt = effective;
    }

    public void markSyncFailed(Instant now) {
        markSyncFailed(null, now);
    }

    public void markSyncFailed(String reason, Instant now) {
        clearPendingKwSync();
        Instant effective = now == null ? Instant.now() : now;
        if (this.type == ResourceType.GIT_REPOSITORY) {
            this.registrationMode = REGISTRATION_MODE_KW_SYNCED;
        }
        this.agentSyncStatus = AgentSyncStatus.SYNC_FAILED;
        if (reason != null && !reason.isBlank()) {
            String trimmed = reason.trim();
            this.lastSyncError = trimmed.length() <= 500 ? trimmed : trimmed.substring(0, 500);
        } else {
            this.lastSyncError = null;
        }
        this.updatedAt = effective;
    }

    public String getLastSyncError() {
        return lastSyncError;
    }

    public void attachExternalSourceId(String kwSourceId, Instant now) {
        if (kwSourceId != null && !kwSourceId.isBlank()) {
            this.externalSourceId = kwSourceId.trim();
            if (this.type == ResourceType.GIT_REPOSITORY) {
                this.registrationMode = REGISTRATION_MODE_KW_SYNCED;
            }
            // Never prematurely promote an active SYNC_PENDING resource to SYNCED before the
            // KW ingestion job finishes and delivers RESOURCE_SYNCED or reconciler completion.
            if (this.pendingKwJobId == null && (this.agentSyncStatus == AgentSyncStatus.NOT_APPLICABLE
                    || this.agentSyncStatus == AgentSyncStatus.SYNC_PENDING_CONTRACT)) {
                this.agentSyncStatus = AgentSyncStatus.SYNCED;
            }
            this.updatedAt = now == null ? Instant.now() : now;
        }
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

    public boolean isImportedWebPage() {
        return type == ResourceType.WEB_PAGE && REGISTRATION_MODE_KW_SYNCED.equals(registrationMode);
    }

    public boolean isBookmarkWebPage() {
        return type == ResourceType.WEB_PAGE && REGISTRATION_MODE_METADATA_ONLY.equals(registrationMode);
    }

    public boolean hasSyncedVersion() {
        return lastSyncedAt != null && externalSourceId != null && !externalSourceId.isBlank();
    }

    public void promoteBookmarkToImportedWebPage(Instant now) {
        Instant effective = now == null ? Instant.now() : now;
        this.registrationMode = REGISTRATION_MODE_KW_SYNCED;
        this.status = ResourceStatus.STORED;
        this.agentSyncStatus = AgentSyncStatus.SYNC_PENDING;
        this.lastSyncError = null;
        this.updatedAt = effective;
    }

    public boolean hasVersionedContent() {
        return type == ResourceType.FILE || isImportedWebPage();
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

    public String getSourceRefKind() {
        return sourceRefKind;
    }

    public String getSourceRefName() {
        return sourceRefName;
    }

    public Boolean getSourceIsPrivate() {
        return sourceIsPrivate;
    }

    public String getExternalSourceId() {
        return externalSourceId;
    }

    public String getLastSyncedCommitSha() {
        return lastSyncedCommitSha;
    }

    public Instant getLastSyncedAt() {
        return lastSyncedAt;
    }

    public String getPendingKwJobId() {
        return pendingKwJobId;
    }

    public String getPendingKwCommitSha() {
        return pendingKwCommitSha;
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

    public ResourceSyncStage getSyncStage() {
        return syncStage;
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
