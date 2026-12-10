package com.knowsphere.organization;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OrganizationMemberRepository extends JpaRepository<OrganizationMemberEntity, UUID> {

    Optional<OrganizationMemberEntity> findByOrganizationIdAndUserId(
            UUID organizationId,
            UUID userId
    );

    Optional<OrganizationMemberEntity> findByOrganizationIdAndUserIdAndStatus(
            UUID organizationId,
            UUID userId,
            OrganizationMemberStatus status
    );
}
