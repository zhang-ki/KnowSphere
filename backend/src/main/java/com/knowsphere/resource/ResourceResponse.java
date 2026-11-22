package com.knowsphere.resource;

import java.time.Instant;
import java.util.UUID;

public record ResourceResponse(
        UUID id,
        UUID knowledgeBaseId,
        UUID spaceId,
        ResourceType type,
        String displayName,
        String sourceUri,
        ResourceSourceMetadata sourceMetadata,
        ResourceStatus status,
        AgentSyncStatus agentSyncStatus,
        ResourceVersionResponse latestVersion,
        UUID createdBy,
        Instant createdAt,
        Instant updatedAt,
        Instant archivedAt,
        Instant deletedAt
) {
    public static ResourceResponse from(ResourceEntity entity, ResourceVersionEntity latestVersion) {
        return new ResourceResponse(
                entity.getId(),
                entity.getKnowledgeBaseId(),
                entity.getSpaceId(),
                entity.getType(),
                entity.getDisplayName(),
                entity.getSourceUri(),
                ResourceSourceMetadata.fromEntity(entity),
                entity.getStatus(),
                entity.getAgentSyncStatus(),
                latestVersion == null ? null : ResourceVersionResponse.from(latestVersion),
                entity.getCreatedBy(),
                entity.getCreatedAt(),
                entity.getUpdatedAt(),
                entity.getArchivedAt(),
                entity.getDeletedAt()
        );
    }
}
