package com.knowsphere.storage;

import java.io.IOException;
import java.io.InputStream;

public record StoredObjectContent(
        String objectKey,
        long sizeBytes,
        InputStream content
) implements AutoCloseable {

    @Override
    public void close() throws IOException {
        if (content != null) {
            content.close();
        }
    }
}
