package com.knowsphere.knowledgeweaver;

import java.util.Locale;
import java.util.UUID;

/**
 * Maps KnowSphere {@code spaceId} 1:1 to KnowledgeWeaver {@code corpus_id} per {@code kw-external-v1}.
 */
public final class KnowledgeWeaverCorpusIds {

    private KnowledgeWeaverCorpusIds() {
    }

    public static String corpusIdForSpace(UUID spaceId) {
        if (spaceId == null) {
            throw new IllegalArgumentException("spaceId must not be null");
        }
        return spaceId.toString().toLowerCase(Locale.ROOT);
    }
}
