package com.knowsphere.resource;

import com.knowsphere.knowledgebase.KnowledgeBaseResourceCountPort;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class KnowledgeBaseResourceCountAdapter implements KnowledgeBaseResourceCountPort {

    private static final List<AgentSyncStatus> INDEXING_STATUSES = List.of(
            AgentSyncStatus.SYNC_PENDING
    );
    private static final List<AgentSyncStatus> UPDATABLE_SYNCED_STATUSES = List.of(
            AgentSyncStatus.SYNC_PENDING,
            AgentSyncStatus.SYNC_FAILED
    );

    private final ResourceRepository resourceRepository;

    public KnowledgeBaseResourceCountAdapter(ResourceRepository resourceRepository) {
        this.resourceRepository = resourceRepository;
    }

    @Override
    @Transactional(readOnly = true)
    public long countCatalogResources(UUID knowledgeBaseId) {
        return resourceRepository.countByKnowledgeBaseIdAndStatusNot(knowledgeBaseId, ResourceStatus.DELETED);
    }

    @Override
    @Transactional(readOnly = true)
    public Map<UUID, Long> countCatalogResourcesByKnowledgeBaseIds(Collection<UUID> knowledgeBaseIds) {
        if (knowledgeBaseIds == null || knowledgeBaseIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, Long> counts = new HashMap<>();
        for (Object[] row : resourceRepository.countGroupedByKnowledgeBaseIds(knowledgeBaseIds, ResourceStatus.DELETED)) {
            UUID kbId = (UUID) row[0];
            Long count = toLong(row[1]);
            counts.put(kbId, count);
        }
        return counts;
    }

    @Override
    @Transactional(readOnly = true)
    public ResourceReadinessCounts countResourceReadiness(UUID knowledgeBaseId) {
        if (knowledgeBaseId == null) {
            return ResourceReadinessCounts.ZERO;
        }
        return countResourceReadinessByKnowledgeBaseIds(List.of(knowledgeBaseId))
                .getOrDefault(knowledgeBaseId, ResourceReadinessCounts.ZERO);
    }

    @Override
    @Transactional(readOnly = true)
    public Map<UUID, ResourceReadinessCounts> countResourceReadinessByKnowledgeBaseIds(
            Collection<UUID> knowledgeBaseIds
    ) {
        if (knowledgeBaseIds == null || knowledgeBaseIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, ResourceReadinessCounts> counts = new HashMap<>();
        List<Object[]> rows = resourceRepository.countReadinessGroupedByKnowledgeBaseIds(
                knowledgeBaseIds,
                ResourceStatus.DELETED,
                ResourceStatus.ARCHIVED,
                AgentSyncStatus.SYNCED,
                UPDATABLE_SYNCED_STATUSES,
                INDEXING_STATUSES,
                AgentSyncStatus.SYNC_FAILED,
                AgentSyncStatus.NOT_APPLICABLE
        );
        for (Object[] row : rows) {
            UUID kbId = (UUID) row[0];
            counts.put(kbId, new ResourceReadinessCounts(
                    toLong(row[1]),
                    toLong(row[2]),
                    toLong(row[3]),
                    toLong(row[4]),
                    toLong(row[5]),
                    toLong(row[6])
            ));
        }
        return counts;
    }

    private static long toLong(Object value) {
        return value instanceof Number number ? number.longValue() : 0L;
    }
}
