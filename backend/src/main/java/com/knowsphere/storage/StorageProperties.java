package com.knowsphere.storage;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "knowsphere.storage")
public class StorageProperties {

    public static final long DEFAULT_MAX_UPLOAD_BYTES = 100L * 1024L * 1024L;

    private String provider = "local";
    private String localRoot = "./var/knowsphere-storage";
    private long maxUploadBytes = DEFAULT_MAX_UPLOAD_BYTES;
    private S3PlaceholderProperties s3 = new S3PlaceholderProperties();

    public String getProvider() {
        return provider;
    }

    public void setProvider(String provider) {
        this.provider = provider;
    }

    public String getLocalRoot() {
        return localRoot;
    }

    public void setLocalRoot(String localRoot) {
        this.localRoot = localRoot;
    }

    public long getMaxUploadBytes() {
        return maxUploadBytes;
    }

    public void setMaxUploadBytes(long maxUploadBytes) {
        this.maxUploadBytes = maxUploadBytes;
    }

    public S3PlaceholderProperties getS3() {
        return s3;
    }

    public void setS3(S3PlaceholderProperties s3) {
        this.s3 = s3;
    }

    public static class S3PlaceholderProperties {
        private String endpoint = "";
        private String bucket = "";
        private String region = "";
        private boolean pathStyleAccess = true;

        public String getEndpoint() {
            return endpoint;
        }

        public void setEndpoint(String endpoint) {
            this.endpoint = endpoint;
        }

        public String getBucket() {
            return bucket;
        }

        public void setBucket(String bucket) {
            this.bucket = bucket;
        }

        public String getRegion() {
            return region;
        }

        public void setRegion(String region) {
            this.region = region;
        }

        public boolean isPathStyleAccess() {
            return pathStyleAccess;
        }

        public void setPathStyleAccess(boolean pathStyleAccess) {
            this.pathStyleAccess = pathStyleAccess;
        }
    }
}
