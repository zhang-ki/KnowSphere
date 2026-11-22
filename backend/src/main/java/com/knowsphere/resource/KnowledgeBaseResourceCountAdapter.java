package com.knowsphere.resource;

import com.knowsphere.knowledgebase.KnowledgeBaseResourceCountPort;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class KnowledgeBaseResourceCountAdapter implements KnowledgeBaseResourceCountPort {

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
            Long count = (Long) row[1];
            counts.put(kbId, count);
        }
        return counts;
    }
}
