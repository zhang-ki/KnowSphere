package com.knowsphere.resource;

import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorDetail;
import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

public final class ResourceUrlValidator {

    private static final int MAX_URI_LENGTH = 2048;
    private static final Set<String> SENSITIVE_QUERY_KEYS = Set.of(
            "password",
            "passwd",
            "pass",
            "pwd",
            "token",
            "access_token",
            "private_token",
            "auth_token",
            "api_key",
            "apikey",
            "secret",
            "client_secret"
    );
    private static final Pattern CONTAINS_WHITESPACE_OR_CTRL = Pattern.compile("[\\s\\x00-\\x1F\\x7F]");

    private ResourceUrlValidator() {
    }

    public static String validateWebPageUrl(String rawUrl) {
        URI uri = parseSafeUri(rawUrl, "source.url");
        String scheme = normalizeScheme(uri, "source.url");
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw ApiException.invalidArgument(
                    "网页资源 URL 仅支持 http 或 https 协议",
                    List.of(new ErrorDetail("source.url", "UNSUPPORTED_SCHEME", "INVALID_WEB_URL_SCHEME", "仅允许 http 或 https 协议"))
            );
        }
        if (hasAnyUserInfo(uri)) {
            throw credentialsForbidden("source.url");
        }
        requireValidHost(uri, "source.url");
        rejectSensitiveQueryParams(uri, "source.url");
        return rawUrl.trim();
    }

    public static String validateGitRepositoryUrl(String rawUrl) {
        URI uri = parseSafeUri(rawUrl, "source.repositoryUrl");
        String scheme = normalizeScheme(uri, "source.repositoryUrl");
        if (!"http".equals(scheme) && !"https".equals(scheme) && !"ssh".equals(scheme)) {
            throw ApiException.invalidArgument(
                    "Git 仓库 URL 仅支持 https、http 或 ssh 协议",
                    List.of(new ErrorDetail("source.repositoryUrl", "UNSUPPORTED_SCHEME", "INVALID_GIT_URL_SCHEME", "仅允许 https、http 或 ssh 协议"))
            );
        }
        if ("http".equals(scheme) || "https".equals(scheme)) {
            if (hasAnyUserInfo(uri)) {
                throw credentialsForbidden("source.repositoryUrl");
            }
        } else {
            String rawUserInfo = uri.getRawUserInfo();
            if (rawUserInfo != null) {
                if (rawUserInfo.contains(":") || !"git".equals(rawUserInfo)) {
                    throw credentialsForbidden("source.repositoryUrl");
                }
            } else if (uri.getRawAuthority() != null && uri.getRawAuthority().contains("@")) {
                throw credentialsForbidden("source.repositoryUrl");
            }
        }
        requireValidHost(uri, "source.repositoryUrl");
        rejectInternalGitHost(uri, "source.repositoryUrl");
        String path = uri.getRawPath();
        if (path == null || path.isBlank() || "/".equals(path)) {
            throw ApiException.invalidArgument(
                    "Git 仓库 URL 必须包含有效的仓库路径",
                    List.of(new ErrorDetail("source.repositoryUrl", "INVALID_PATH", "INVALID_GIT_REPOSITORY_PATH", "请提供包含仓库路径的 Git URL"))
            );
        }
        rejectSensitiveQueryParams(uri, "source.repositoryUrl");
        return rawUrl.trim();
    }

    private static URI parseSafeUri(String rawUrl, String field) {
        if (rawUrl == null || rawUrl.isBlank()) {
            throw ApiException.invalidArgument(
                    "来源 URL 不能为空",
                    List.of(new ErrorDetail(field, "REQUIRED", "URL_REQUIRED", "请提供有效的来源 URL"))
            );
        }
        String trimmed = rawUrl.trim();
        if (trimmed.length() > MAX_URI_LENGTH) {
            throw ApiException.invalidArgument(
                    "来源 URL 长度不能超过 2048 个字符",
                    List.of(new ErrorDetail(field, "MAX_LENGTH_EXCEEDED", "URL_TOO_LONG", "来源 URL 过长"))
            );
        }
        if (CONTAINS_WHITESPACE_OR_CTRL.matcher(trimmed).find()) {
            throw ApiException.invalidArgument(
                    "来源 URL 包含非法空白或控制字符",
                    List.of(new ErrorDetail(field, "INVALID_FORMAT", "INVALID_URL_FORMAT", "URL 格式不合法"))
            );
        }
        try {
            return new URI(trimmed);
        } catch (URISyntaxException ex) {
            throw ApiException.invalidArgument(
                    "来源 URL 格式不合法",
                    List.of(new ErrorDetail(field, "INVALID_FORMAT", "INVALID_URL_FORMAT", "请提供符合 RFC 3986 的 URL"))
            );
        }
    }

    private static String normalizeScheme(URI uri, String field) {
        if (uri.getScheme() == null || uri.getScheme().isBlank()) {
            throw ApiException.invalidArgument(
                    "来源 URL 缺少协议头",
                    List.of(new ErrorDetail(field, "INVALID_FORMAT", "MISSING_URL_SCHEME", "请提供包含协议头的完整 URL"))
            );
        }
        return uri.getScheme().toLowerCase(Locale.ROOT);
    }

    private static boolean hasAnyUserInfo(URI uri) {
        if (uri.getRawUserInfo() != null) {
            return true;
        }
        String rawAuthority = uri.getRawAuthority();
        return rawAuthority != null && rawAuthority.contains("@");
    }

    private static void requireValidHost(URI uri, String field) {
        String host = uri.getHost();
        if (host == null || host.isBlank()) {
            throw ApiException.invalidArgument(
                    "来源 URL 缺少有效主机名",
                    List.of(new ErrorDetail(field, "INVALID_FORMAT", "MISSING_URL_HOST", "请提供包含有效主机名的 URL"))
            );
        }
    }

    private static void rejectInternalGitHost(URI uri, String field) {
        String host = uri.getHost();
        if (host == null) {
            return;
        }
        String normalized = host.trim().toLowerCase(Locale.ROOT);
        if (normalized.startsWith("[") && normalized.endsWith("]")) {
            normalized = normalized.substring(1, normalized.length() - 1);
        }
        if ("localhost".equals(normalized)
                || normalized.endsWith(".localhost")
                || normalized.endsWith(".local")
                || normalized.endsWith(".internal")
                || "host.docker.internal".equals(normalized)
                || "metadata.google.internal".equals(normalized)) {
            throw ApiException.invalidArgument(
                    "Git 仓库 URL 不允许指向本机或内网主机",
                    List.of(new ErrorDetail(field, "FORBIDDEN_HOST", "INTERNAL_GIT_HOST_FORBIDDEN", "请提供公开可访问的 Git 仓库地址"))
            );
        }
        boolean looksLikeIpLiteral = normalized.contains(":") || normalized.matches("^[0-9.]+$");
        if (looksLikeIpLiteral) {
            try {
                InetAddress addr = InetAddress.getByName(normalized);
                if (!PublicWebPageFetcher.isPublicAddress(addr)) {
                    throw ApiException.invalidArgument(
                            "Git 仓库 URL 不允许指向内网或保留 IP 地址",
                            List.of(new ErrorDetail(field, "FORBIDDEN_HOST", "INTERNAL_GIT_HOST_FORBIDDEN", "请提供公开可访问的 Git 仓库地址"))
                    );
                }
            } catch (UnknownHostException ex) {
                throw ApiException.invalidArgument(
                        "Git 仓库 URL 包含无效主机地址",
                        List.of(new ErrorDetail(field, "INVALID_FORMAT", "INVALID_URL_HOST", "请提供有效的 Git 仓库地址"))
                );
            }
        }
    }

    private static void rejectSensitiveQueryParams(URI uri, String field) {
        String rawQuery = uri.getRawQuery();
        if (rawQuery == null || rawQuery.isBlank()) {
            return;
        }
        String[] pairs = rawQuery.split("&");
        for (String pair : pairs) {
            int eqIdx = pair.indexOf('=');
            String key = (eqIdx >= 0 ? pair.substring(0, eqIdx) : pair).trim().toLowerCase(Locale.ROOT);
            if (SENSITIVE_QUERY_KEYS.contains(key)) {
                throw credentialsForbidden(field);
            }
        }
    }

    private static ApiException credentialsForbidden(String field) {
        return ApiException.invalidArgument(
                "来源 URL 严禁包含用户名、密码或访问令牌等凭据信息",
                List.of(new ErrorDetail(
                        field,
                        "CREDENTIALS_FORBIDDEN",
                        "CREDENTIALS_IN_URL_FORBIDDEN",
                        "请移除 URL 中嵌入的用户名、密码或访问令牌后重试"
                ))
        );
    }
}
