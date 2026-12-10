package com.knowsphere.knowledgebase;

import java.time.Instant;
import java.util.UUID;

public record KnowledgeBaseResponse(
        UUID id,
        UUID spaceId,
        String name,
        String description,
        KnowledgeBaseStatus status,
        long resourceCount,
        long searchableResourceCount,
        long indexingResourceCount,
        long failedResourceCount,
        long bookmarkResourceCount,
        long archivedResourceCount,
        UUID createdBy,
        Instant createdAt,
        Instant updatedAt
) {
    public static KnowledgeBaseResponse from(KnowledgeBaseEntity entity, long resourceCount) {
        return new KnowledgeBaseResponse(
                entity.getId(),
                entity.getSpaceId(),
                entity.getName(),
                entity.getDescription(),
                entity.getStatus(),
                resourceCount,
                0L,
                0L,
                0L,
                0L,
                0L,
                entity.getCreatedBy(),
                entity.getCreatedAt(),
                entity.getUpdatedAt()
        );
    }

    public static KnowledgeBaseResponse from(
            KnowledgeBaseEntity entity,
            KnowledgeBaseResourceCountPort.ResourceReadinessCounts counts
    ) {
        KnowledgeBaseResourceCountPort.ResourceReadinessCounts safe =
                counts == null ? KnowledgeBaseResourceCountPort.ResourceReadinessCounts.ZERO : counts;
        return new KnowledgeBaseResponse(
                entity.getId(),
                entity.getSpaceId(),
                entity.getName(),
                entity.getDescription(),
                entity.getStatus(),
                safe.total(),
                safe.searchable(),
                safe.indexing(),
                safe.failed(),
                safe.bookmark(),
                safe.archived(),
                entity.getCreatedBy(),
                entity.getCreatedAt(),
                entity.getUpdatedAt()
        );
    }
}
