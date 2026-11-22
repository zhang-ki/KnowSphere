package com.knowsphere.knowledgebase;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

public interface KnowledgeBaseResourceCountPort {

    long countCatalogResources(UUID knowledgeBaseId);

    Map<UUID, Long> countCatalogResourcesByKnowledgeBaseIds(Collection<UUID> knowledgeBaseIds);
}
