package com.knowsphere.resource;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

public record ResourceSourceMetadata(
        String url,
        String repositoryUrl,
        String branch,
        String revisionHint,
        String registrationMode,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String refKind,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String refName,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        Boolean isPrivate,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String kwSourceId,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String latestCommitSha,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        Instant lastSyncedAt
) {
    public static ResourceSourceMetadata fromEntity(ResourceEntity entity) {
        return switch (entity.getType()) {
            case FILE -> null;
            case WEB_PAGE -> new ResourceSourceMetadata(
                    entity.getSourceUri(),
                    null,
                    null,
                    null,
                    entity.getRegistrationMode(),
                    null,
                    null,
                    null,
                    entity.getExternalSourceId(),
                    null,
                    entity.getLastSyncedAt()
            );
            case GIT_REPOSITORY -> new ResourceSourceMetadata(
                    null,
                    entity.getSourceUri(),
                    entity.getSourceBranch(),
                    entity.getSourceRevisionHint(),
                    entity.getRegistrationMode(),
                    entity.getSourceRefKind(),
                    entity.getSourceRefName(),
                    entity.getSourceIsPrivate(),
                    entity.getExternalSourceId(),
                    entity.getLastSyncedCommitSha(),
                    entity.getLastSyncedAt()
            );
        };
    }
}
