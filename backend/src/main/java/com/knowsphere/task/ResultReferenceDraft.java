package com.knowsphere.task;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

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
        boolean authorizationRequired
) {
}
