package com.knowsphere.resource;

import java.time.Instant;
import java.util.UUID;

public record ResourceVersionResponse(
        UUID id,
        UUID resourceId,
        int versionNo,
        String fileName,
        String mediaType,
        Long sizeBytes,
        String checksumSha256,
        String sourceRevision,
        ResourceVersionStatus status,
        UUID createdBy,
        Instant createdAt
) {
    public static ResourceVersionResponse from(ResourceVersionEntity entity) {
        return new ResourceVersionResponse(
                entity.getId(),
                entity.getResourceId(),
                entity.getVersionNo(),
                entity.getFileName(),
                entity.getMediaType(),
                entity.getSizeBytes(),
                entity.getChecksumSha256(),
                entity.getSourceRevision(),
                entity.getStatus(),
                entity.getCreatedBy(),
                entity.getCreatedAt()
        );
    }
}
