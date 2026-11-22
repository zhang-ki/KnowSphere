package com.knowsphere.storage;

import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.ErrorDetail;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class LocalObjectStorageAdapter implements ObjectStoragePort {

    private static final Logger log = LoggerFactory.getLogger(LocalObjectStorageAdapter.class);
    private static final Pattern SAFE_SEGMENT_PATTERN = Pattern.compile("^[A-Za-z0-9._-]+$");

    private final Path rootPath;

    public LocalObjectStorageAdapter(StorageProperties properties) {
        String configuredRoot = properties.getLocalRoot();
        if (configuredRoot == null || configuredRoot.isBlank()) {
            throw new IllegalStateException("knowsphere.storage.local-root must not be blank");
        }
        this.rootPath = Paths.get(configuredRoot).toAbsolutePath().normalize();
    }

    @Override
    public StoredObjectMetadata putObject(String objectKey, InputStream content, long sizeBytes, String mediaType) {
        if (content == null) {
            throw ApiException.invalidArgument("上传对象内容不能为空");
        }
        Path target = resolveSafePath(objectKey);
        Path parent = target.getParent();
        if (parent == null) {
            throw invalidObjectKey();
        }

        Path tempFile = null;
        try {
            Files.createDirectories(parent);
            ensureNoSymlinksBetweenRootAnd(parent);
            tempFile = Files.createTempFile(parent, ".upload-", ".tmp");

            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            long written = 0L;
            try (DigestInputStream digestStream = new DigestInputStream(content, sha256);
                 OutputStream out = Files.newOutputStream(tempFile)) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = digestStream.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                    written += read;
                }
                out.flush();
            }

            if (sizeBytes >= 0 && written != sizeBytes) {
                throw ApiException.invalidArgument(
                        "上传文件字节数与声明长度不一致",
                        List.of(new ErrorDetail("file", "SIZE_MISMATCH", "BYTE_COUNT_MISMATCH", "文件传输不完整"))
                );
            }

            try {
                Files.move(tempFile, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(tempFile, target, StandardCopyOption.REPLACE_EXISTING);
            }
            tempFile = null;

            String checksum = HexFormat.of().formatHex(sha256.digest());
            return new StoredObjectMetadata(objectKey, written, checksum);
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException ex) {
            log.error("Failed to write object to local storage for key={}", objectKey, ex);
            throw new ApiException(
                    ErrorCode.DEPENDENCY_UNAVAILABLE,
                    "平台对象存储写入失败，请稍后重试",
                    List.of(new ErrorDetail("storage", "STORAGE_WRITE_FAILED", "OBJECT_STORE_UNAVAILABLE", "对象存储暂不可用"))
            );
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algorithm unavailable", ex);
        } finally {
            if (tempFile != null) {
                try {
                    Files.deleteIfExists(tempFile);
                } catch (IOException cleanupEx) {
                    log.warn("Failed to clean up temp upload file for key={}", objectKey, cleanupEx);
                }
            }
        }
    }

    @Override
    public StoredObjectContent loadObject(String objectKey) {
        Path target = resolveSafePath(objectKey);
        try {
            ensureNoSymlinksBetweenRootAnd(target);
            if (!Files.exists(target) || !Files.isRegularFile(target)) {
                throw new ApiException(
                        ErrorCode.DEPENDENCY_UNAVAILABLE,
                        "请求的文件对象不存在或暂不可读取",
                        List.of(new ErrorDetail("storage", "OBJECT_MISSING", "OBJECT_NOT_ACCESSIBLE", "底层存储对象缺失"))
                );
            }
            long size = Files.size(target);
            InputStream stream = Files.newInputStream(target);
            return new StoredObjectContent(objectKey, size, stream);
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException ex) {
            log.error("Failed to read object from local storage for key={}", objectKey, ex);
            throw new ApiException(
                    ErrorCode.DEPENDENCY_UNAVAILABLE,
                    "平台对象存储读取失败，请稍后重试",
                    List.of(new ErrorDetail("storage", "STORAGE_READ_FAILED", "OBJECT_STORE_UNAVAILABLE", "对象存储暂不可用"))
            );
        }
    }

    @Override
    public boolean deleteObject(String objectKey) {
        Path target = resolveSafePath(objectKey);
        try {
            ensureNoSymlinksBetweenRootAnd(target);
            return Files.deleteIfExists(target);
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException ex) {
            log.error("Failed to delete object from local storage for key={}", objectKey, ex);
            throw new ApiException(
                    ErrorCode.DEPENDENCY_UNAVAILABLE,
                    "平台对象存储清理失败，请稍后重试",
                    List.of(new ErrorDetail("storage", "STORAGE_DELETE_FAILED", "OBJECT_STORE_UNAVAILABLE", "对象存储暂不可用"))
            );
        }
    }

    public Path resolveSafePath(String objectKey) {
        if (objectKey == null || objectKey.isBlank()) {
            throw invalidObjectKey();
        }
        if (objectKey.startsWith("/") || objectKey.contains("\\") || objectKey.indexOf('\0') >= 0) {
            throw invalidObjectKey();
        }
        String[] segments = objectKey.split("/", -1);
        for (String segment : segments) {
            if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment) || !SAFE_SEGMENT_PATTERN.matcher(segment).matches()) {
                throw invalidObjectKey();
            }
        }
        Path candidate = rootPath.resolve(objectKey).normalize();
        if (!candidate.startsWith(rootPath) || candidate.equals(rootPath)) {
            throw invalidObjectKey();
        }
        return candidate;
    }

    private void ensureNoSymlinksBetweenRootAnd(Path path) throws IOException {
        Path current = path;
        while (current != null && current.startsWith(rootPath)) {
            if (Files.exists(current) && Files.isSymbolicLink(current)) {
                throw invalidObjectKey();
            }
            if (current.equals(rootPath)) {
                break;
            }
            current = current.getParent();
        }
    }

    private ApiException invalidObjectKey() {
        return ApiException.invalidArgument(
                "对象存储路径不合法",
                List.of(new ErrorDetail("objectKey", "INVALID_PATH", "PATH_TRAVERSAL_REJECTED", "非法对象路径"))
        );
    }
}
