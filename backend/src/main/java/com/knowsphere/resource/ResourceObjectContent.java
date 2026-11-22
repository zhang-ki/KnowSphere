package com.knowsphere.resource;

import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

public record ResourceObjectContent(
        UUID versionId,
        UUID resourceId,
        int versionNo,
        String fileName,
        String mediaType,
        long sizeBytes,
        String checksumSha256,
        InputStream content
) implements AutoCloseable {

    @Override
    public void close() throws IOException {
        if (content != null) {
            content.close();
        }
    }
}
