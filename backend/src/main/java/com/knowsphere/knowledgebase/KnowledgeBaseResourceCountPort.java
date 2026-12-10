package com.knowsphere.knowledgebase;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

public interface KnowledgeBaseResourceCountPort {

    record ResourceReadinessCounts(
            long total,
            long searchable,
            long indexing,
            long failed,
            long bookmark,
            long archived
    ) {
        public static final ResourceReadinessCounts ZERO = new ResourceReadinessCounts(0, 0, 0, 0, 0, 0);
    }

    long countCatalogResources(UUID knowledgeBaseId);

    Map<UUID, Long> countCatalogResourcesByKnowledgeBaseIds(Collection<UUID> knowledgeBaseIds);

    ResourceReadinessCounts countResourceReadiness(UUID knowledgeBaseId);

    Map<UUID, ResourceReadinessCounts> countResourceReadinessByKnowledgeBaseIds(Collection<UUID> knowledgeBaseIds);
}
