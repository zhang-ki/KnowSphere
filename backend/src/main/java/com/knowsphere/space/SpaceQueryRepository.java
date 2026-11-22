package com.knowsphere.space;

import com.knowsphere.shared.PageResponse;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

@Repository
public class SpaceQueryRepository {

    private final EntityManager entityManager;

    public SpaceQueryRepository(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    public List<SpaceResponse> findAllAccessibleSpaces(UUID userId) {
        String jpql = """
                SELECT new com.knowsphere.space.SpaceResponse(
                    s.id,
                    s.name,
                    s.type,
                    s.ownerUserId,
                    s.organizationId,
                    sm.role,
                    s.status,
                    s.createdAt,
                    s.updatedAt
                )
                FROM SpaceEntity s, SpaceMemberEntity sm
                WHERE sm.spaceId = s.id
                  AND sm.userId = :userId
                  AND sm.status = :activeStatus
                ORDER BY s.createdAt ASC, s.id ASC
                """;
        return entityManager.createQuery(jpql, SpaceResponse.class)
                .setParameter("userId", userId)
                .setParameter("activeStatus", MembershipStatus.ACTIVE)
                .getResultList();
    }

    public PageResponse<SpaceResponse> findAccessibleSpaces(
            UUID userId,
            SpaceType type,
            UUID organizationId,
            SpaceStatus status,
            Pageable pageable
    ) {
        StringBuilder where = new StringBuilder("""
                FROM SpaceEntity s, SpaceMemberEntity sm
                WHERE sm.spaceId = s.id
                  AND sm.userId = :userId
                  AND sm.status = :activeStatus
                """);
        if (type != null) {
            where.append(" AND s.type = :type");
        }
        if (organizationId != null) {
            where.append(" AND s.organizationId = :organizationId");
        }
        if (status != null) {
            where.append(" AND s.status = :status");
        }

        String selectJpql = """
                SELECT new com.knowsphere.space.SpaceResponse(
                    s.id,
                    s.name,
                    s.type,
                    s.ownerUserId,
                    s.organizationId,
                    sm.role,
                    s.status,
                    s.createdAt,
                    s.updatedAt
                )
                """ + where + " ORDER BY s.createdAt ASC, s.id ASC";
        String countJpql = "SELECT COUNT(s.id) " + where;

        TypedQuery<SpaceResponse> selectQuery = entityManager.createQuery(selectJpql, SpaceResponse.class);
        TypedQuery<Long> countQuery = entityManager.createQuery(countJpql, Long.class);

        bindCommonParams(selectQuery, userId, type, organizationId, status);
        bindCommonParams(countQuery, userId, type, organizationId, status);

        selectQuery.setFirstResult((int) pageable.getOffset());
        selectQuery.setMaxResults(pageable.getPageSize());

        List<SpaceResponse> items = selectQuery.getResultList();
        long total = countQuery.getSingleResult();
        return new PageResponse<>(items, pageable.getPageNumber() + 1, pageable.getPageSize(), total);
    }

    private void bindCommonParams(
            TypedQuery<?> query,
            UUID userId,
            SpaceType type,
            UUID organizationId,
            SpaceStatus status
    ) {
        query.setParameter("userId", userId);
        query.setParameter("activeStatus", MembershipStatus.ACTIVE);
        if (type != null) {
            query.setParameter("type", type);
        }
        if (organizationId != null) {
            query.setParameter("organizationId", organizationId);
        }
        if (status != null) {
            query.setParameter("status", status);
        }
    }
}
