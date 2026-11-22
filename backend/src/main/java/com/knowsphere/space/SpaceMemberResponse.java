package com.knowsphere.space;

import com.knowsphere.identity.UserEntity;
import java.time.Instant;
import java.util.UUID;

public record SpaceMemberResponse(
        UUID id,
        UUID spaceId,
        UUID userId,
        String displayName,
        String email,
        SpaceRole role,
        MembershipStatus status,
        UUID invitedBy,
        Instant createdAt,
        Instant updatedAt
) {
    public static SpaceMemberResponse from(SpaceMemberEntity member, UserEntity user) {
        return new SpaceMemberResponse(
                member.getId(),
                member.getSpaceId(),
                member.getUserId(),
                user.getDisplayName(),
                user.getEmail(),
                member.getRole(),
                member.getStatus(),
                member.getInvitedBy(),
                member.getCreatedAt(),
                member.getUpdatedAt()
        );
    }
}
