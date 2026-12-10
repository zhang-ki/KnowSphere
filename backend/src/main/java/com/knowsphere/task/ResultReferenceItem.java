package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.UUID;

public record ResultReferenceItem(
        UUID id,
        ReferenceType referenceType,
        UUID knowledgeBaseId,
        UUID resourceId,
        UUID resourceVersionId,
        String displayLabel,
        String excerptSummary,
        String locatorHint,
        String opaqueRef,
        boolean authorizationRequired,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        Boolean isHistorical,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String sourceRevisionId,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String commitSha
) {
    public ResultReferenceItem(
            UUID id,
            ReferenceType referenceType,
            UUID knowledgeBaseId,
            UUID resourceId,
            UUID resourceVersionId,
            String displayLabel,
            String excerptSummary,
            String locatorHint,
            String opaqueRef,
            boolean authorizationRequired
    ) {
        this(
                id,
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
                null
        );
    }

    public static ResultReferenceItem from(ResultReferenceEntity entity) {
        return new ResultReferenceItem(
                entity.getId(),
                entity.getReferenceType(),
                entity.getKnowledgeBaseId(),
                entity.getResourceId(),
                entity.getResourceVersionId(),
                entity.getDisplayLabel(),
                entity.getExcerptSummary(),
                entity.getLocatorHint(),
                entity.getOpaqueRef(),
                entity.isAuthorizationRequired(),
                entity.getIsHistorical(),
                entity.getSourceRevisionId(),
                entity.getCommitSha()
        );
    }
}
