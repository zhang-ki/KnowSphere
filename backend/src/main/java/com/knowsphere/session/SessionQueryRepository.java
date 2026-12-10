package com.knowsphere.session;

import com.knowsphere.shared.PageResponse;
import com.knowsphere.space.MembershipStatus;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

@Repository
public class SessionQueryRepository {

    private final EntityManager entityManager;
    private final SessionTaskCountPort taskCountPort;

    public SessionQueryRepository(
            EntityManager entityManager,
            SessionTaskCountPort taskCountPort
    ) {
        this.entityManager = entityManager;
        this.taskCountPort = taskCountPort;
    }

    public PageResponse<SessionResponse> findAccessibleSessions(
            UUID userId,
            UUID spaceId,
            SessionStatus status,
            Pageable pageable
    ) {
        StringBuilder where = new StringBuilder("""
                FROM SessionEntity s, SpaceMemberEntity sm
                WHERE sm.spaceId = s.spaceId
                  AND sm.userId = :userId
                  AND sm.status = :activeStatus
                """);
        if (spaceId != null) {
            where.append(" AND s.spaceId = :spaceId");
        }
        if (status != null) {
            where.append(" AND s.status = :status");
        }

        String selectJpql = "SELECT s " + where + " ORDER BY s.updatedAt DESC, s.createdAt DESC, s.id ASC";
        String countJpql = "SELECT COUNT(s.id) " + where;

        TypedQuery<SessionEntity> selectQuery = entityManager.createQuery(selectJpql, SessionEntity.class);
        TypedQuery<Long> countQuery = entityManager.createQuery(countJpql, Long.class);

        bindCommonParams(selectQuery, userId, spaceId, status);
        bindCommonParams(countQuery, userId, spaceId, status);

        selectQuery.setFirstResult((int) pageable.getOffset());
        selectQuery.setMaxResults(pageable.getPageSize());

        List<SessionEntity> entities = selectQuery.getResultList();
        long total = countQuery.getSingleResult();

        List<UUID> sessionIds = entities.stream().map(SessionEntity::getId).toList();
        Map<UUID, Long> counts = sessionIds.isEmpty()
                ? Map.of()
                : taskCountPort.countTasksBySessionIds(sessionIds);

        List<SessionResponse> items = entities.stream()
                .map(s -> SessionResponse.from(s, counts.getOrDefault(s.getId(), 0L)))
                .toList();

        return new PageResponse<>(items, pageable.getPageNumber() + 1, pageable.getPageSize(), total);
    }

    private void bindCommonParams(
            TypedQuery<?> query,
            UUID userId,
            UUID spaceId,
            SessionStatus status
    ) {
        query.setParameter("userId", userId);
        query.setParameter("activeStatus", MembershipStatus.ACTIVE);
        if (spaceId != null) {
            query.setParameter("spaceId", spaceId);
        }
        if (status != null) {
            query.setParameter("status", status);
        }
    }
}
