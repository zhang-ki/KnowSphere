package com.knowsphere.space;

import com.knowsphere.shared.PageResponse;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

@Repository
public class SpaceMemberQueryRepository {

    private final EntityManager entityManager;

    public SpaceMemberQueryRepository(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    public PageResponse<SpaceMemberResponse> findMembers(
            UUID spaceId,
            MembershipStatus status,
            Pageable pageable
    ) {
        StringBuilder where = new StringBuilder("""
                FROM SpaceMemberEntity sm, UserEntity u
                WHERE sm.userId = u.id
                  AND sm.spaceId = :spaceId
                """);
        if (status != null) {
            where.append(" AND sm.status = :status");
        }

        String selectJpql = """
                SELECT new com.knowsphere.space.SpaceMemberResponse(
                    sm.id,
                    sm.spaceId,
                    sm.userId,
                    u.displayName,
                    u.email,
                    sm.role,
                    sm.status,
                    sm.invitedBy,
                    sm.createdAt,
                    sm.updatedAt
                )
                """ + where + " ORDER BY sm.createdAt ASC, sm.id ASC";
        String countJpql = "SELECT COUNT(sm.id) " + where;

        TypedQuery<SpaceMemberResponse> selectQuery = entityManager.createQuery(selectJpql, SpaceMemberResponse.class);
        TypedQuery<Long> countQuery = entityManager.createQuery(countJpql, Long.class);

        selectQuery.setParameter("spaceId", spaceId);
        countQuery.setParameter("spaceId", spaceId);
        if (status != null) {
            selectQuery.setParameter("status", status);
            countQuery.setParameter("status", status);
        }

        selectQuery.setFirstResult((int) pageable.getOffset());
        selectQuery.setMaxResults(pageable.getPageSize());

        List<SpaceMemberResponse> items = selectQuery.getResultList();
        long total = countQuery.getSingleResult();
        return new PageResponse<>(items, pageable.getPageNumber() + 1, pageable.getPageSize(), total);
    }
}
