package com.knowsphere.storage;

import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.ErrorDetail;
import java.io.InputStream;
import java.util.List;

public class UnavailableObjectStorageAdapter implements ObjectStoragePort {

    @Override
    public StoredObjectMetadata putObject(String objectKey, InputStream content, long sizeBytes, String mediaType) {
        throw unavailable();
    }

    @Override
    public StoredObjectContent loadObject(String objectKey) {
        throw unavailable();
    }

    @Override
    public boolean deleteObject(String objectKey) {
        throw unavailable();
    }

    private ApiException unavailable() {
        return new ApiException(
                ErrorCode.DEPENDENCY_UNAVAILABLE,
                "平台对象存储尚未配置或暂不可用，请稍后重试",
                List.of(new ErrorDetail("storage", "PROVIDER_UNCONFIGURED", "OBJECT_STORE_UNAVAILABLE", "当前环境未配置可用的对象存储适配器"))
        );
    }
}
