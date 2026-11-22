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
                entity.getCreatedBy(),
                entity.getCreatedAt(),
                entity.getUpdatedAt()
        );
    }
}
