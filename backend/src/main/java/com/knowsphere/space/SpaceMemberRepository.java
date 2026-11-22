package com.knowsphere.space;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SpaceMemberRepository extends JpaRepository<SpaceMemberEntity, UUID> {

    Optional<SpaceMemberEntity> findBySpaceIdAndUserId(UUID spaceId, UUID userId);

    Optional<SpaceMemberEntity> findBySpaceIdAndUserIdAndStatus(
            UUID spaceId,
            UUID userId,
            MembershipStatus status
    );

    long countBySpaceIdAndRoleAndStatus(UUID spaceId, SpaceRole role, MembershipStatus status);
}
