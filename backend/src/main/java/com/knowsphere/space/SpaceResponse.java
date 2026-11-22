package com.knowsphere.space;

import java.time.Instant;
import java.util.UUID;

public record SpaceResponse(
        UUID id,
        String name,
        SpaceType type,
        UUID ownerUserId,
        UUID organizationId,
        SpaceRole role,
        SpaceStatus status,
        Instant createdAt,
        Instant updatedAt
) {
    public static SpaceResponse from(SpaceEntity space, SpaceRole role) {
        return new SpaceResponse(
                space.getId(),
                space.getName(),
                space.getType(),
                space.getOwnerUserId(),
                space.getOrganizationId(),
                role,
                space.getStatus(),
                space.getCreatedAt(),
                space.getUpdatedAt()
        );
    }
}
