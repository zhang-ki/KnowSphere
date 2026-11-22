package com.knowsphere.task;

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
        boolean authorizationRequired
) {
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
                entity.isAuthorizationRequired()
        );
    }
}
