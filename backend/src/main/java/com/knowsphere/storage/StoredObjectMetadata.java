package com.knowsphere.storage;

public record StoredObjectMetadata(
        String objectKey,
        long sizeBytes,
        String checksumSha256
) {
}
