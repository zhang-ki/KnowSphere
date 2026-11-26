package com.knowsphere.auth;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OrganizationInvitationRepository extends JpaRepository<OrganizationInvitationEntity, UUID> {

    List<OrganizationInvitationEntity> findByEmailNormalizedAndStatus(String emailNormalized, String status);

    List<OrganizationInvitationEntity> findByOrganizationIdOrderByCreatedAtDesc(UUID organizationId);
}
