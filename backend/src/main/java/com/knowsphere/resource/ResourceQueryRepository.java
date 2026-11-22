package com.knowsphere.resource;

import com.knowsphere.shared.PageResponse;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

@Repository
public class ResourceQueryRepository {

    private final EntityManager entityManager;
    private final ResourceVersionRepository resourceVersionRepository;

    public ResourceQueryRepository(
            EntityManager entityManager,
            ResourceVersionRepository resourceVersionRepository
    ) {
        this.entityManager = entityManager;
        this.resourceVersionRepository = resourceVersionRepository;
    }

    public PageResponse<ResourceResponse> findResources(
            UUID knowledgeBaseId,
            ResourceType type,
            ResourceStatus status,
            boolean includeArchived,
            String keyword,
            Pageable pageable
    ) {
        StringBuilder where = new StringBuilder("""
                FROM ResourceEntity r
                WHERE r.knowledgeBaseId = :knowledgeBaseId
                """);
        if (status != null) {
            where.append(" AND r.status = :status");
        } else {
            where.append(" AND r.status <> :deletedStatus");
            if (!includeArchived) {
                where.append(" AND r.status <> :archivedStatus");
            }
        }
        if (type != null) {
            where.append(" AND r.type = :type");
        }
        String trimmedKeyword = keyword == null ? null : keyword.trim();
        if (trimmedKeyword != null && !trimmedKeyword.isEmpty()) {
            where.append(" AND LOWER(r.displayName) LIKE :qPattern ESCAPE '!'");
        }

        String selectJpql = "SELECT r " + where + " ORDER BY r.createdAt ASC, r.id ASC";
        String countJpql = "SELECT COUNT(r.id) " + where;

        TypedQuery<ResourceEntity> selectQuery = entityManager.createQuery(selectJpql, ResourceEntity.class);
        TypedQuery<Long> countQuery = entityManager.createQuery(countJpql, Long.class);

        bindParams(selectQuery, knowledgeBaseId, type, status, includeArchived, trimmedKeyword);
        bindParams(countQuery, knowledgeBaseId, type, status, includeArchived, trimmedKeyword);

        selectQuery.setFirstResult((int) pageable.getOffset());
        selectQuery.setMaxResults(pageable.getPageSize());

        List<ResourceEntity> resources = selectQuery.getResultList();
        long total = countQuery.getSingleResult();

        List<UUID> latestVersionIds = resources.stream()
                .map(ResourceEntity::getLatestVersionId)
                .filter(Objects::nonNull)
                .toList();

        Map<UUID, ResourceVersionEntity> versionsById = latestVersionIds.isEmpty()
                ? Map.of()
                : resourceVersionRepository.findAllById(latestVersionIds).stream()
                        .collect(Collectors.toMap(ResourceVersionEntity::getId, Function.identity()));

        List<ResourceResponse> items = resources.stream()
                .map(r -> ResourceResponse.from(
                        r,
                        r.getLatestVersionId() == null ? null : versionsById.get(r.getLatestVersionId())
                ))
                .toList();

        return new PageResponse<>(items, pageable.getPageNumber() + 1, pageable.getPageSize(), total);
    }

    private void bindParams(
            TypedQuery<?> query,
            UUID knowledgeBaseId,
            ResourceType type,
            ResourceStatus status,
            boolean includeArchived,
            String trimmedKeyword
    ) {
        query.setParameter("knowledgeBaseId", knowledgeBaseId);
        if (status != null) {
            query.setParameter("status", status);
        } else {
            query.setParameter("deletedStatus", ResourceStatus.DELETED);
            if (!includeArchived) {
                query.setParameter("archivedStatus", ResourceStatus.ARCHIVED);
            }
        }
        if (type != null) {
            query.setParameter("type", type);
        }
        if (trimmedKeyword != null && !trimmedKeyword.isEmpty()) {
            String escaped = trimmedKeyword
                    .replace("!", "!!")
                    .replace("%", "!%")
                    .replace("_", "!_");
            query.setParameter("qPattern", "%" + escaped.toLowerCase(Locale.ROOT) + "%");
        }
    }
}
