package com.knowsphere.organization;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OrganizationRepository extends JpaRepository<OrganizationEntity, UUID> {

    boolean existsBySlug(String slug);

    @Query(
            value = """
                    SELECT o.* FROM organizations o
                    WHERE EXISTS (
                        SELECT 1 FROM organization_members om
                        WHERE om.organization_id = o.id
                          AND om.user_id = :userId
                          AND om.status = 'ACTIVE'
                    ) OR EXISTS (
                        SELECT 1 FROM spaces s
                        JOIN space_members sm ON sm.space_id = s.id
                        WHERE s.organization_id = o.id
                          AND sm.user_id = :userId
                          AND sm.status = 'ACTIVE'
                    )
                    ORDER BY o.created_at ASC, o.id ASC
                    """,
            countQuery = """
                    SELECT COUNT(*) FROM organizations o
                    WHERE EXISTS (
                        SELECT 1 FROM organization_members om
                        WHERE om.organization_id = o.id
                          AND om.user_id = :userId
                          AND om.status = 'ACTIVE'
                    ) OR EXISTS (
                        SELECT 1 FROM spaces s
                        JOIN space_members sm ON sm.space_id = s.id
                        WHERE s.organization_id = o.id
                          AND sm.user_id = :userId
                          AND sm.status = 'ACTIVE'
                    )
                    """,
            nativeQuery = true
    )
    Page<OrganizationEntity> findVisibleOrganizations(@Param("userId") UUID userId, Pageable pageable);

    @Query(
            value = """
                    SELECT o.* FROM organizations o
                    WHERE EXISTS (
                        SELECT 1 FROM organization_members om
                        WHERE om.organization_id = o.id
                          AND om.user_id = :userId
                          AND om.status = 'ACTIVE'
                    ) OR EXISTS (
                        SELECT 1 FROM spaces s
                        JOIN space_members sm ON sm.space_id = s.id
                        WHERE s.organization_id = o.id
                          AND sm.user_id = :userId
                          AND sm.status = 'ACTIVE'
                    )
                    ORDER BY o.created_at ASC, o.id ASC
                    """,
            nativeQuery = true
    )
    List<OrganizationEntity> findAllVisibleOrganizations(@Param("userId") UUID userId);

    @Query(
            value = """
                    SELECT o.* FROM organizations o
                    WHERE o.id = :organizationId
                      AND (
                        EXISTS (
                            SELECT 1 FROM organization_members om
                            WHERE om.organization_id = o.id
                              AND om.user_id = :userId
                              AND om.status = 'ACTIVE'
                        ) OR EXISTS (
                            SELECT 1 FROM spaces s
                            JOIN space_members sm ON sm.space_id = s.id
                            WHERE s.organization_id = o.id
                              AND sm.user_id = :userId
                              AND sm.status = 'ACTIVE'
                        )
                      )
                    """,
            nativeQuery = true
    )
    Optional<OrganizationEntity> findVisibleOrganizationById(
            @Param("organizationId") UUID organizationId,
            @Param("userId") UUID userId
    );
}
