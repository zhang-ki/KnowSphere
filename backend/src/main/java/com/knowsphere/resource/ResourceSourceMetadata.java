package com.knowsphere.resource;

public record ResourceSourceMetadata(
        String url,
        String repositoryUrl,
        String branch,
        String revisionHint,
        String registrationMode
) {
    public static ResourceSourceMetadata fromEntity(ResourceEntity entity) {
        return switch (entity.getType()) {
            case FILE -> null;
            case WEB_PAGE -> new ResourceSourceMetadata(
                    entity.getSourceUri(),
                    null,
                    null,
                    null,
                    entity.getRegistrationMode()
            );
            case GIT_REPOSITORY -> new ResourceSourceMetadata(
                    null,
                    entity.getSourceUri(),
                    entity.getSourceBranch(),
                    entity.getSourceRevisionHint(),
                    entity.getRegistrationMode()
            );
        };
    }
}
