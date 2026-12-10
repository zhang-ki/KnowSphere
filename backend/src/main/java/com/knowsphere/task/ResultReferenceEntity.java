package com.knowsphere.task;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "result_references")
public class ResultReferenceEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "task_result_id", nullable = false, updatable = false)
    private UUID taskResultId;

    @Column(name = "task_id", nullable = false, updatable = false)
    private UUID taskId;

    @Column(name = "space_id", nullable = false, updatable = false)
    private UUID spaceId;

    @Column(name = "ordinal", nullable = false, updatable = false)
    private int ordinal;

    @Enumerated(EnumType.STRING)
    @Column(name = "reference_type", nullable = false, length = 32, updatable = false)
    private ReferenceType referenceType;

    @Column(name = "knowledge_base_id", updatable = false)
    private UUID knowledgeBaseId;

    @Column(name = "resource_id", updatable = false)
    private UUID resourceId;

    @Column(name = "resource_version_id", updatable = false)
    private UUID resourceVersionId;

    @Column(name = "display_label", nullable = false, length = 255, updatable = false)
    private String displayLabel;

    @Column(name = "excerpt_summary", length = 2000, updatable = false)
    private String excerptSummary;

    @Column(name = "locator_hint", length = 255, updatable = false)
    private String locatorHint;

    @Column(name = "opaque_ref", length = 255, updatable = false)
    private String opaqueRef;

    @Column(name = "authorization_required", nullable = false, updatable = false)
    private boolean authorizationRequired;

    @Column(name = "is_historical", updatable = false)
    private Boolean isHistorical;

    @Column(name = "source_revision_id", length = 128, updatable = false)
    private String sourceRevisionId;

    @Column(name = "commit_sha", length = 64, updatable = false)
    private String commitSha;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected ResultReferenceEntity() {
    }

    public ResultReferenceEntity(
            UUID id,
            UUID taskResultId,
            UUID taskId,
            UUID spaceId,
            int ordinal,
            ReferenceType referenceType,
            UUID knowledgeBaseId,
            UUID resourceId,
            UUID resourceVersionId,
            String displayLabel,
            String excerptSummary,
            String locatorHint,
            String opaqueRef,
            boolean authorizationRequired,
            Instant createdAt
    ) {
        this(
                id,
                taskResultId,
                taskId,
                spaceId,
                ordinal,
                referenceType,
                knowledgeBaseId,
                resourceId,
                resourceVersionId,
                displayLabel,
                excerptSummary,
                locatorHint,
                opaqueRef,
                authorizationRequired,
                null,
                null,
                null,
                createdAt
        );
    }

    public ResultReferenceEntity(
            UUID id,
            UUID taskResultId,
            UUID taskId,
            UUID spaceId,
            int ordinal,
            ReferenceType referenceType,
            UUID knowledgeBaseId,
            UUID resourceId,
            UUID resourceVersionId,
            String displayLabel,
            String excerptSummary,
            String locatorHint,
            String opaqueRef,
            boolean authorizationRequired,
            Boolean isHistorical,
            String sourceRevisionId,
            String commitSha,
            Instant createdAt
    ) {
        this.id = id;
        this.taskResultId = taskResultId;
        this.taskId = taskId;
        this.spaceId = spaceId;
        this.ordinal = ordinal;
        this.referenceType = referenceType;
        this.knowledgeBaseId = knowledgeBaseId;
        this.resourceId = resourceId;
        this.resourceVersionId = resourceVersionId;
        this.displayLabel = displayLabel;
        this.excerptSummary = excerptSummary;
        this.locatorHint = locatorHint;
        this.opaqueRef = opaqueRef;
        this.authorizationRequired = authorizationRequired;
        this.isHistorical = isHistorical;
        this.sourceRevisionId = sourceRevisionId;
        this.commitSha = commitSha;
        this.createdAt = createdAt;
    }

    public UUID getId() {
        return id;
    }

    public UUID getTaskResultId() {
        return taskResultId;
    }

    public UUID getTaskId() {
        return taskId;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public int getOrdinal() {
        return ordinal;
    }

    public ReferenceType getReferenceType() {
        return referenceType;
    }

    public UUID getKnowledgeBaseId() {
        return knowledgeBaseId;
    }

    public UUID getResourceId() {
        return resourceId;
    }

    public UUID getResourceVersionId() {
        return resourceVersionId;
    }

    public String getDisplayLabel() {
        return displayLabel;
    }

    public String getExcerptSummary() {
        return excerptSummary;
    }

    public String getLocatorHint() {
        return locatorHint;
    }

    public String getOpaqueRef() {
        return opaqueRef;
    }

    public boolean isAuthorizationRequired() {
        return authorizationRequired;
    }

    public Boolean getIsHistorical() {
        return isHistorical;
    }

    public String getSourceRevisionId() {
        return sourceRevisionId;
    }

    public String getCommitSha() {
        return commitSha;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
