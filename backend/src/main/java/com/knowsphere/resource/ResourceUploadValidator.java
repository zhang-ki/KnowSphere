package com.knowsphere.resource;

import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.storage.StorageProperties;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CoderResult;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

@Component
public class ResourceUploadValidator {

    private static final int MAX_FILENAME_LENGTH = 255;
    private static final int HEADER_CAPTURE_BYTES = 64;
    private static final int MAX_ZIP_ENTRIES = 10_000;
    private static final long MAX_ZIP_UNCOMPRESSED_BYTES = 100L * 1024 * 1024;
    private static final long MAX_ZIP_COMPRESSION_RATIO = 100L;
    private static final long MIN_ZIP_RATIO_FLOOR_BYTES = 4L * 1024 * 1024;

    private static final Map<String, AllowedFormat> ALLOWED_FORMATS = Map.of(
            "pdf", new AllowedFormat("application/pdf", Set.of("application/pdf"), FormatKind.PDF),
            "docx", new AllowedFormat(
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    Set.of("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
                    FormatKind.DOCX
            ),
            "zip", new AllowedFormat("application/zip", Set.of("application/zip", "application/x-zip-compressed"), FormatKind.ZIP),
            "md", new AllowedFormat("text/markdown", Set.of("text/markdown", "text/x-markdown", "text/plain", "application/octet-stream"), FormatKind.TEXT),
            "markdown", new AllowedFormat("text/markdown", Set.of("text/markdown", "text/x-markdown", "text/plain", "application/octet-stream"), FormatKind.TEXT),
            "txt", new AllowedFormat("text/plain", Set.of("text/plain"), FormatKind.TEXT),
            "html", new AllowedFormat("text/html", Set.of("text/html", "application/xhtml+xml", "text/plain", "application/octet-stream"), FormatKind.TEXT),
            "py", new AllowedFormat("text/x-python", Set.of("text/x-python", "text/x-python-script", "application/x-python-code", "text/plain", "application/octet-stream"), FormatKind.TEXT)
    );

    private final StorageProperties storageProperties;

    public ResourceUploadValidator(StorageProperties storageProperties) {
        this.storageProperties = storageProperties;
    }

    String checksum(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is unavailable", ex);
        }
    }

    public ValidatedUpload validate(MultipartFile file) {
        if (file == null) {
            throw ApiException.invalidArgument(
                    "缺少必需的上传文件",
                    List.of(new ErrorDetail("file", "REQUIRED", "FILE_REQUIRED", "请上传文件"))
            );
        }

        String sanitizedFileName = validateFileName(file.getOriginalFilename());
        long maxUploadBytes = storageProperties.getMaxUploadBytes();
        if (file.getSize() > maxUploadBytes) {
            throw payloadTooLarge(maxUploadBytes);
        }

        DigestAndHeader digestAndHeader = readSizeAndDigest(file, maxUploadBytes);
        if (digestAndHeader.sizeBytes() == 0L) {
            throw ApiException.invalidArgument(
                    "上传文件不能为空",
                    List.of(new ErrorDetail("file", "EMPTY_FILE", "EMPTY_FILE_REJECTED", "不允许上传 0 字节空文件"))
            );
        }

        String extension = extractExtension(sanitizedFileName);
        AllowedFormat format = extension == null ? null : ALLOWED_FORMATS.get(extension);
        if (format == null) {
            throw unsupportedMediaType("不支持的文件扩展名，仅允许 PDF、DOCX、Markdown、TXT、HTML、ZIP 或 Python 文件");
        }

        String normalizedContentType = normalizeContentType(file.getContentType());
        if (normalizedContentType == null || !format.allowedDeclaredTypes().contains(normalizedContentType)) {
            throw unsupportedMediaType("声明的 Content-Type 与文件类型不匹配或不受支持");
        }

        verifyFileContentSignature(file, format.kind(), digestAndHeader.header(), digestAndHeader.headerLength());

        return new ValidatedUpload(
                sanitizedFileName,
                format.canonicalMediaType(),
                digestAndHeader.sizeBytes(),
                digestAndHeader.checksumSha256()
        );
    }

    private String validateFileName(String rawFileName) {
        if (rawFileName == null || rawFileName.isBlank()) {
            throw ApiException.invalidArgument(
                    "上传文件名不能为空",
                    List.of(new ErrorDetail("file", "INVALID_FILENAME", "FILENAME_REQUIRED", "请提供有效的文件名"))
            );
        }
        String trimmed = rawFileName.trim();
        if (trimmed.length() > MAX_FILENAME_LENGTH) {
            throw ApiException.invalidArgument(
                    "上传文件名长度不能超过 255 个字符",
                    List.of(new ErrorDetail("file", "INVALID_FILENAME", "FILENAME_TOO_LONG", "文件名过长"))
            );
        }
        if (trimmed.contains("/") || trimmed.contains("\\") || trimmed.indexOf('\0') >= 0 || trimmed.contains("..")) {
            throw ApiException.invalidArgument(
                    "上传文件名包含非法路径或路径穿越字符",
                    List.of(new ErrorDetail("file", "INVALID_FILENAME", "PATH_TRAVERSAL_REJECTED", "文件名不得包含路径分隔符或 .."))
            );
        }
        if (".".equals(trimmed) || "..".equals(trimmed) || trimmed.endsWith(".")) {
            throw ApiException.invalidArgument(
                    "上传文件名格式不合法",
                    List.of(new ErrorDetail("file", "INVALID_FILENAME", "INVALID_FILENAME_FORMAT", "文件名格式无效"))
            );
        }
        for (int i = 0; i < trimmed.length(); i++) {
            char ch = trimmed.charAt(i);
            if (ch < 0x20 || ch == 0x7F) {
                throw ApiException.invalidArgument(
                        "上传文件名包含非法控制字符",
                        List.of(new ErrorDetail("file", "INVALID_FILENAME", "CONTROL_CHAR_REJECTED", "文件名包含不可见控制字符"))
                );
            }
        }
        return trimmed;
    }

    private DigestAndHeader readSizeAndDigest(MultipartFile file, long maxUploadBytes) {
        try (InputStream in = file.getInputStream()) {
            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[8192];
            byte[] header = new byte[HEADER_CAPTURE_BYTES];
            int headerLength = 0;
            long totalBytes = 0L;

            int read;
            while ((read = in.read(buffer)) != -1) {
                totalBytes += read;
                if (totalBytes > maxUploadBytes) {
                    throw payloadTooLarge(maxUploadBytes);
                }
                sha256.update(buffer, 0, read);
                if (headerLength < HEADER_CAPTURE_BYTES) {
                    int toCopy = Math.min(read, HEADER_CAPTURE_BYTES - headerLength);
                    System.arraycopy(buffer, 0, header, headerLength, toCopy);
                    headerLength += toCopy;
                }
            }
            return new DigestAndHeader(totalBytes, HexFormat.of().formatHex(sha256.digest()), header, headerLength);
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException ex) {
            throw ApiException.invalidArgument(
                    "读取上传文件内容失败",
                    List.of(new ErrorDetail("file", "UNREADABLE_UPLOAD", "FILE_READ_FAILED", "请重新选择有效文件后上传"))
            );
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algorithm unavailable", ex);
        }
    }

    private String extractExtension(String fileName) {
        int lastDot = fileName.lastIndexOf('.');
        if (lastDot <= 0 || lastDot >= fileName.length() - 1) {
            return null;
        }
        return fileName.substring(lastDot + 1).toLowerCase(Locale.ROOT);
    }

    private String normalizeContentType(String rawContentType) {
        if (rawContentType == null || rawContentType.isBlank()) {
            return null;
        }
        int semicolon = rawContentType.indexOf(';');
        String base = semicolon >= 0 ? rawContentType.substring(0, semicolon) : rawContentType;
        String normalized = base.trim().toLowerCase(Locale.ROOT);
        return normalized.isEmpty() ? null : normalized;
    }

    private void verifyFileContentSignature(MultipartFile file, FormatKind kind, byte[] header, int headerLength) {
        switch (kind) {
            case PDF -> verifyPdfSignature(header, headerLength);
            case DOCX -> verifyZipArchive(file, header, headerLength, true);
            case ZIP -> verifyZipArchive(file, header, headerLength, false);
            case TEXT -> verifyUtf8TextContent(file, header, headerLength);
        }
    }

    private void verifyPdfSignature(byte[] header, int headerLength) {
        if (headerLength < 5
                || header[0] != '%'
                || header[1] != 'P'
                || header[2] != 'D'
                || header[3] != 'F'
                || header[4] != '-') {
            throw unsupportedMediaType("文件内容签名与 PDF 格式不符");
        }
    }

    private void verifyZipArchive(MultipartFile file, byte[] header, int headerLength, boolean requireDocxOoxml) {
        if (headerLength < 4
                || header[0] != 0x50
                || header[1] != 0x4B
                || header[2] != 0x03
                || header[3] != 0x04) {
            throw unsupportedMediaType(requireDocxOoxml ? "文件内容签名与 DOCX 格式不符" : "文件内容签名与 ZIP 格式不符");
        }
        long archiveSize = Math.max(1L, file.getSize());
        long maxAllowedUncompressedBytes = Math.min(
                MAX_ZIP_UNCOMPRESSED_BYTES,
                Math.max(MIN_ZIP_RATIO_FLOOR_BYTES, archiveSize * MAX_ZIP_COMPRESSION_RATIO)
        );
        try (ZipInputStream zis = new ZipInputStream(file.getInputStream(), StandardCharsets.UTF_8)) {
            int entryCount = 0;
            long totalUncompressedBytes = 0L;
            byte[] drainBuf = new byte[8192];
            boolean hasContentTypes = false;
            boolean hasWordDocument = false;
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                entryCount++;
                if (entryCount > MAX_ZIP_ENTRIES) {
                    throw unsupportedMediaType("压缩包条目数超出平台校验上限");
                }
                String name = entry.getName();
                validateZipEntryName(name);
                if ("[Content_Types].xml".equals(name)) {
                    hasContentTypes = true;
                } else if (name.startsWith("word/") && name.length() > "word/".length()) {
                    hasWordDocument = true;
                }
                long declaredSize = entry.getSize();
                if (declaredSize > maxAllowedUncompressedBytes
                        || (declaredSize > 0 && totalUncompressedBytes + declaredSize > maxAllowedUncompressedBytes)) {
                    throw unsupportedMediaType("压缩包解压体积或压缩比超出平台安全限制");
                }
                int read;
                while ((read = zis.read(drainBuf)) != -1) {
                    totalUncompressedBytes += read;
                    if (totalUncompressedBytes > maxAllowedUncompressedBytes) {
                        throw unsupportedMediaType("压缩包解压体积或压缩比超出平台安全限制");
                    }
                }
                zis.closeEntry();
            }
            if (entryCount == 0) {
                throw unsupportedMediaType("压缩包内容为空或结构无效");
            }
            if (requireDocxOoxml && (!hasContentTypes || !hasWordDocument)) {
                throw unsupportedMediaType("DOCX 压缩结构校验失败，缺少 OOXML 文档特征条目");
            }
        } catch (ZipException ex) {
            throw unsupportedMediaType("文件不是有效的 ZIP/OOXML 归档结构");
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException | IllegalArgumentException ex) {
            throw unsupportedMediaType("读取或解析归档文件签名失败");
        }
    }

    private void validateZipEntryName(String rawName) {
        if (rawName == null || rawName.isBlank()) {
            throw unsupportedMediaType("压缩包包含空文件名条目");
        }
        if (rawName.startsWith("/") || rawName.startsWith("\\") || rawName.contains(":")) {
            throw unsupportedMediaType("压缩包包含不安全的绝对路径条目");
        }
        for (int i = 0; i < rawName.length(); i++) {
            char ch = rawName.charAt(i);
            if (ch == '\0' || ch < 0x20 || ch == 0x7F) {
                throw unsupportedMediaType("压缩包条目名称包含非法控制字符");
            }
        }
        String normalized = rawName.replace('\\', '/');
        for (String segment : normalized.split("/")) {
            if ("..".equals(segment)) {
                throw unsupportedMediaType("压缩包包含路径穿越条目");
            }
        }
    }

    private void verifyUtf8TextContent(MultipartFile file, byte[] header, int headerLength) {
        if (hasBinaryMagicPrefix(header, headerLength)) {
            throw unsupportedMediaType("检测到伪装为文本的二进制文件签名");
        }
        CharsetDecoder decoder = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT);

        ByteBuffer byteBuf = ByteBuffer.allocate(8192);
        CharBuffer charBuf = CharBuffer.allocate(8192);
        byte[] chunk = new byte[4096];

        try (InputStream in = file.getInputStream()) {
            int read;
            while ((read = in.read(chunk)) != -1) {
                for (int i = 0; i < read; i++) {
                    byte b = chunk[i];
                    if (b == 0) {
                        throw unsupportedMediaType("文本文件禁止包含 NUL 字节或伪装二进制内容");
                    }
                    if (b >= 0 && b < 0x20 && b != '\t' && b != '\n' && b != '\r') {
                        throw unsupportedMediaType("文本文件包含非法二进制控制字符");
                    }
                    if (b == 0x7F) {
                        throw unsupportedMediaType("文本文件包含非法 DEL 控制字符");
                    }
                }

                int offset = 0;
                while (offset < read) {
                    int space = byteBuf.remaining();
                    int toPut = Math.min(space, read - offset);
                    byteBuf.put(chunk, offset, toPut);
                    offset += toPut;
                    byteBuf.flip();
                    CoderResult result = decoder.decode(byteBuf, charBuf, false);
                    if (result.isError()) {
                        result.throwException();
                    }
                    byteBuf.compact();
                    charBuf.clear();
                }
            }

            byteBuf.flip();
            CoderResult endResult = decoder.decode(byteBuf, charBuf, true);
            if (endResult.isError()) {
                endResult.throwException();
            }
            charBuf.clear();
            CoderResult flushResult = decoder.flush(charBuf);
            if (flushResult.isError()) {
                flushResult.throwException();
            }
        } catch (CharacterCodingException ex) {
            throw unsupportedMediaType("文本文件不是有效的 UTF-8 编码，疑似伪装二进制文件");
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException ex) {
            throw ApiException.invalidArgument(
                    "读取上传文本内容失败",
                    List.of(new ErrorDetail("file", "UNREADABLE_UPLOAD", "FILE_READ_FAILED", "请重新选择有效文件后上传"))
            );
        }
    }

    private boolean hasBinaryMagicPrefix(byte[] header, int len) {
        if (len >= 5 && header[0] == '%' && header[1] == 'P' && header[2] == 'D' && header[3] == 'F' && header[4] == '-') {
            return true;
        }
        if (len >= 4 && header[0] == 0x50 && header[1] == 0x4B && header[2] == 0x03 && header[3] == 0x04) {
            return true;
        }
        if (len >= 2 && header[0] == 'M' && header[1] == 'Z') {
            return true;
        }
        if (len >= 4 && header[0] == 0x7F && header[1] == 'E' && header[2] == 'L' && header[3] == 'F') {
            return true;
        }
        if (len >= 4 && (header[0] & 0xFF) == 0x89 && header[1] == 'P' && header[2] == 'N' && header[3] == 'G') {
            return true;
        }
        return false;
    }

    private ApiException payloadTooLarge(long maxUploadBytes) {
        long maxMiB = Math.max(1L, maxUploadBytes / (1024L * 1024L));
        return new ApiException(
                ErrorCode.PAYLOAD_TOO_LARGE,
                "上传文件超出平台限制（最大 " + maxUploadBytes + " 字节）",
                List.of(new ErrorDetail(
                        "file",
                        "SIZE_LIMIT_EXCEEDED",
                        maxUploadBytes == StorageProperties.DEFAULT_MAX_UPLOAD_BYTES
                                ? "MAX_100_MIB"
                                : "MAX_" + maxMiB + "_MIB_EXCEEDED",
                        "请拆分文件或压缩后重新上传"
                ))
        );
    }

    public String resolveVersionFormatFamily(String fileName, String mediaType) {
        String ext = fileName == null ? null : extractExtension(fileName.trim());
        if (ext != null) {
            return switch (ext) {
                case "pdf" -> "pdf";
                case "docx" -> "docx";
                case "zip" -> "zip";
                case "py" -> "python_repo";
                case "md", "markdown", "txt", "html" -> "markdown";
                default -> null;
            };
        }
        String normalizedMedia = normalizeContentType(mediaType);
        if (normalizedMedia == null) {
            return null;
        }
        return switch (normalizedMedia) {
            case "application/pdf" -> "pdf";
            case "application/vnd.openxmlformats-officedocument.wordprocessingml.document" -> "docx";
            case "application/zip", "application/x-zip-compressed" -> "zip";
            case "text/x-python", "text/x-python-script", "application/x-python-code" -> "python_repo";
            case "text/markdown", "text/x-markdown", "text/plain", "text/html", "application/xhtml+xml" -> "markdown";
            default -> null;
        };
    }

    private ApiException unsupportedMediaType(String message) {
        return new ApiException(
                ErrorCode.UNSUPPORTED_MEDIA_TYPE,
                message,
                List.of(new ErrorDetail(
                        "file",
                        "MEDIA_TYPE_OR_SIGNATURE_REJECTED",
                        "ALLOWED_PDF_DOCX_MD",
                        "仅允许受控白名单文档类型（PDF、DOCX、Markdown、纯文本、HTML、ZIP、Python 源码）"
                ))
        );
    }

    public record ValidatedUpload(
            String fileName,
            String mediaType,
            long sizeBytes,
            String checksumSha256
    ) {
    }

    private enum FormatKind {
        PDF,
        DOCX,
        ZIP,
        TEXT
    }

    private record AllowedFormat(
            String canonicalMediaType,
            Set<String> allowedDeclaredTypes,
            FormatKind kind
    ) {
    }

    private record DigestAndHeader(
            long sizeBytes,
            String checksumSha256,
            byte[] header,
            int headerLength
    ) {
    }
}
