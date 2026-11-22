package com.knowsphere.storage;

import java.io.InputStream;

public interface ObjectStoragePort {

    StoredObjectMetadata putObject(String objectKey, InputStream content, long sizeBytes, String mediaType);

    StoredObjectContent loadObject(String objectKey);

    boolean deleteObject(String objectKey);
}
