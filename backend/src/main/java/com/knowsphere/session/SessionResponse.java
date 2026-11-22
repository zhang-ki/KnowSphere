package com.knowsphere.session;

import java.time.Instant;
import java.util.UUID;

public record SessionResponse(
        UUID id,
        UUID spaceId,
        UUID ownerUserId,
        String title,
        SessionStatus status,
        long taskCount,
        Instant createdAt,
        Instant updatedAt
) {
    public static SessionResponse from(SessionEntity entity, long taskCount) {
        return new SessionResponse(
                entity.getId(),
                entity.getSpaceId(),
                entity.getOwnerUserId(),
                entity.getTitle(),
                entity.getStatus(),
                taskCount,
                entity.getCreatedAt(),
                entity.getUpdatedAt()
        );
    }
}
