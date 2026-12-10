package com.knowsphere.knowledgebase;

import com.knowsphere.shared.PageResponse;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

@Repository
public class KnowledgeBaseQueryRepository {

    private final EntityManager entityManager;
    private final KnowledgeBaseResourceCountPort resourceCountPort;

    public KnowledgeBaseQueryRepository(
            EntityManager entityManager,
            KnowledgeBaseResourceCountPort resourceCountPort
    ) {
        this.entityManager = entityManager;
        this.resourceCountPort = resourceCountPort;
    }

    public PageResponse<KnowledgeBaseResponse> findBySpace(
            UUID spaceId,
            KnowledgeBaseStatus status,
            Pageable pageable
    ) {
        StringBuilder where = new StringBuilder("""
                FROM KnowledgeBaseEntity kb
                WHERE kb.spaceId = :spaceId
                """);
        if (status != null) {
            where.append(" AND kb.status = :status");
        }

        String selectJpql = "SELECT kb " + where + " ORDER BY kb.createdAt ASC, kb.id ASC";
        String countJpql = "SELECT COUNT(kb.id) " + where;

        TypedQuery<KnowledgeBaseEntity> selectQuery = entityManager.createQuery(selectJpql, KnowledgeBaseEntity.class);
        TypedQuery<Long> countQuery = entityManager.createQuery(countJpql, Long.class);

        selectQuery.setParameter("spaceId", spaceId);
        countQuery.setParameter("spaceId", spaceId);
        if (status != null) {
            selectQuery.setParameter("status", status);
            countQuery.setParameter("status", status);
        }

        selectQuery.setFirstResult((int) pageable.getOffset());
        selectQuery.setMaxResults(pageable.getPageSize());

        List<KnowledgeBaseEntity> entities = selectQuery.getResultList();
        long total = countQuery.getSingleResult();

        List<UUID> kbIds = entities.stream().map(KnowledgeBaseEntity::getId).toList();
        Map<UUID, KnowledgeBaseResourceCountPort.ResourceReadinessCounts> counts = kbIds.isEmpty()
                ? Map.of()
                : resourceCountPort.countResourceReadinessByKnowledgeBaseIds(kbIds);

        List<KnowledgeBaseResponse> items = entities.stream()
                .map(kb -> KnowledgeBaseResponse.from(
                        kb,
                        counts.getOrDefault(kb.getId(), KnowledgeBaseResourceCountPort.ResourceReadinessCounts.ZERO)
                ))
                .toList();

        return new PageResponse<>(items, pageable.getPageNumber() + 1, pageable.getPageSize(), total);
    }
}
