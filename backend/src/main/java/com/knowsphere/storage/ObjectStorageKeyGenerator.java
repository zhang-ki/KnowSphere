package com.knowsphere.storage;

import java.util.Objects;
import java.util.UUID;

public final class ObjectStorageKeyGenerator {

    private ObjectStorageKeyGenerator() {
    }

    public static String forResourceVersion(
            UUID spaceId,
            UUID knowledgeBaseId,
            UUID resourceId,
            int versionNo,
            UUID objectId
    ) {
        Objects.requireNonNull(spaceId, "spaceId must not be null");
        Objects.requireNonNull(knowledgeBaseId, "knowledgeBaseId must not be null");
        Objects.requireNonNull(resourceId, "resourceId must not be null");
        Objects.requireNonNull(objectId, "objectId must not be null");
        if (versionNo < 1) {
            throw new IllegalArgumentException("versionNo must be >= 1");
        }
        return "spaces/%s/kbs/%s/resources/%s/v%d/%s".formatted(
                spaceId,
                knowledgeBaseId,
                resourceId,
                versionNo,
                objectId
        );
    }
}
