package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.UUID;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ResultReferenceDraft(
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
        Boolean isHistorical,
        String sourceRevisionId,
        String commitSha
) {
    public ResultReferenceDraft(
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
}
