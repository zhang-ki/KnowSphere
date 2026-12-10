package com.knowsphere.knowledgeweaver;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.ErrorDetail;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.http.MediaType;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * HTTP client calling KnowledgeWeaver's loopback FastAPI ({@code /v1/*}) with strict error sanitization.
 */
public class HttpKnowledgeWeaverClient implements KnowledgeWeaverClient {

    private static final Pattern SECRET_PATTERN = Pattern.compile(
            "(?i)(?:ghp_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|bearer\\s+[A-Za-z0-9._-]+|x-access-token:[^@\\s]+|https?://[^:@\\s]+:[^@\\s]+@)"
    );

    private final KnowledgeWeaverProperties properties;
    private final RestClient restClient;
    private final ObjectMapper objectMapper;

    public HttpKnowledgeWeaverClient(
            KnowledgeWeaverProperties properties,
            RestClient restClient,
            ObjectMapper objectMapper
    ) {
        this.properties = properties;
        this.restClient = restClient;
        this.objectMapper = objectMapper;
    }

    @Override
    public boolean isConfigured() {
        return properties.isConfigured();
    }

    @Override
    public List<JsonNode> listSources(String corpusId, String originType) {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/sources")
                .queryParam("corpus_id", corpusId);
        if (originType != null && !originType.isBlank()) {
            builder.queryParam("origin_type", originType);
        }
        JsonNode root = getJson(builder.build().encode().toUri());
        List<JsonNode> items = new ArrayList<>();
        if (root != null && root.isArray()) {
            root.forEach(items::add);
        }
        return items;
    }

    @Override
    public JsonNode registerGitHubSource(Map<String, Object> body) {
        URI uri = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/sources/github")
                .build().encode().toUri();
        return postJson(uri, body);
    }

    @Override
    public JsonNode refreshSource(String kwSourceId, Map<String, Object> body) {
        URI uri = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/sources/{sourceId}/refresh")
                .buildAndExpand(kwSourceId)
                .encode()
                .toUri();
        return postJson(uri, body);
    }

    @Override
    public JsonNode getJob(String jobId) {
        return getJob(jobId, null);
    }

    @Override
    public JsonNode getJob(String jobId, String corpusId) {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/jobs/{jobId}");
        if (corpusId != null && !corpusId.isBlank()) {
            builder.queryParam("corpus_id", corpusId);
        }
        URI uri = builder.encode().buildAndExpand(jobId).toUri();
        return getJson(uri);
    }

    @Override
    public JsonNode listSourceRevisions(
            String kwSourceId,
            String corpusId,
            String branch,
            String commitPrefix,
            String since,
            String until,
            int offset,
            int limit
    ) {
        UriComponentsBuilder builder = UriComponentsBuilder
                .fromUriString(requireBaseUrl() + "/v1/sources/{sourceId}/revisions")
                .queryParam("corpus_id", corpusId)
                .queryParam("limit", limit);
        if (offset > 0) {
            builder.queryParam("offset", offset);
        }
        if (branch != null && !branch.isBlank()) {
            builder.queryParam("branch", branch);
        }
        if (commitPrefix != null && !commitPrefix.isBlank()) {
            builder.queryParam("commit_prefix", commitPrefix);
        }
        if (since != null && !since.isBlank()) {
            builder.queryParam("since", since);
        }
        if (until != null && !until.isBlank()) {
            builder.queryParam("until", until);
        }
        return getJson(builder.buildAndExpand(kwSourceId).encode().toUri());
    }

    @Override
    public JsonNode diffSourceVersions(String kwSourceId, Map<String, Object> body) {
        URI uri = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/sources/{sourceId}/diff")
                .buildAndExpand(kwSourceId)
                .encode()
                .toUri();
        return postJson(uri, body);
    }

    @Override
    public JsonNode getOutline(
            String corpusId,
            String kwSourceId,
            String path,
            String revisionId,
            int maxDepth,
            int limit
    ) {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/outline")
                .queryParam("corpus_id", corpusId)
                .queryParam("source_id", kwSourceId)
                .queryParam("source_ids", kwSourceId)
                .queryParam("max_depth", maxDepth)
                .queryParam("limit", limit);
        if (path != null && !path.isBlank()) {
            builder.queryParam("path", path);
        }
        if (revisionId != null && !revisionId.isBlank()) {
            builder.queryParam("revision_id", revisionId);
        }
        return getJson(builder.build().encode().toUri());
    }

    @Override
    public JsonNode readContext(Map<String, Object> body) {
        URI uri = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/context/read")
                .build().encode().toUri();
        return postJson(uri, body);
    }

    @Override
    public JsonNode grepText(Map<String, Object> body) {
        URI uri = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/grep")
                .build().encode().toUri();
        return postJson(uri, body);
    }

    @Override
    public JsonNode traceCallGraph(
            String corpusId,
            String kwSourceId,
            String symbol,
            String revisionId,
            String direction,
            int maxDepth
    ) {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(requireBaseUrl() + "/v1/call-graph")
                .queryParam("corpus_id", corpusId)
                .queryParam("source_id", kwSourceId)
                .queryParam("source_ids", kwSourceId)
                .queryParam("symbol", symbol)
                .queryParam("direction", direction)
                .queryParam("max_depth", maxDepth);
        if (revisionId != null && !revisionId.isBlank()) {
            builder.queryParam("revision_id", revisionId);
        }
        return getJson(builder.build().encode().toUri());
    }

    private String requireBaseUrl() {
        String url = properties.normalizedBaseUrl();
        if (url.isBlank()) {
            throw new ApiException(
                    ErrorCode.DEPENDENCY_UNAVAILABLE,
                    "KnowledgeWeaver 服务地址未配置",
                    List.of(new ErrorDetail("knowledgeweaver", "NOT_CONFIGURED", "KW_API_NOT_CONFIGURED", "请先配置 KNOWSPHERE_KW_API_URL"))
            );
        }
        return url;
    }

    private JsonNode getJson(URI uri) {
        try {
            String raw = restClient.get()
                    .uri(uri)
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(String.class);
            return parseBody(raw);
        } catch (RestClientResponseException ex) {
            throw translateHttpError(ex);
        } catch (ResourceAccessException ex) {
            throw new ApiException(
                    ErrorCode.DEPENDENCY_UNAVAILABLE,
                    "无法连接 KnowledgeWeaver 服务，请稍后重试",
                    List.of(new ErrorDetail("knowledgeweaver", "UNREACHABLE", "KW_API_UNREACHABLE", "下游 KnowledgeWeaver 连接超时或拒绝连接"))
            );
        }
    }

    private JsonNode postJson(URI uri, Map<String, Object> body) {
        try {
            String raw = restClient.post()
                    .uri(uri)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(String.class);
            return parseBody(raw);
        } catch (RestClientResponseException ex) {
            throw translateHttpError(ex);
        } catch (ResourceAccessException ex) {
            throw new ApiException(
                    ErrorCode.DEPENDENCY_UNAVAILABLE,
                    "无法连接 KnowledgeWeaver 服务，请稍后重试",
                    List.of(new ErrorDetail("knowledgeweaver", "UNREACHABLE", "KW_API_UNREACHABLE", "下游 KnowledgeWeaver 连接超时或拒绝连接"))
            );
        }
    }

    private JsonNode parseBody(String raw) {
        if (raw == null || raw.isBlank()) {
            return objectMapper.createObjectNode();
        }
        try {
            return objectMapper.readTree(raw);
        } catch (Exception ex) {
            throw new ApiException(
                    ErrorCode.DEPENDENCY_UNAVAILABLE,
                    "KnowledgeWeaver 返回了无效的 JSON 响应",
                    List.of(new ErrorDetail("knowledgeweaver", "INVALID_RESPONSE", "KW_INVALID_JSON", "下游响应解析失败"))
            );
        }
    }

    private ApiException translateHttpError(RestClientResponseException ex) {
        String kwCode = "KW_ERROR";
        String kwMessage = "KnowledgeWeaver 请求处理失败";
        try {
            String raw = ex.getResponseBodyAsString();
            if (raw != null && !raw.isBlank()) {
                JsonNode node = objectMapper.readTree(raw);
                if (node.hasNonNull("code")) {
                    kwCode = node.path("code").asText("KW_ERROR");
                }
                if (node.hasNonNull("message")) {
                    kwMessage = sanitizeMessage(node.path("message").asText(kwMessage));
                }
            }
        } catch (Exception ignored) {
            // Keep default sanitized message
        }

        ErrorCode mapped = switch (kwCode) {
            case "MISSING_REFERENCE" -> ErrorCode.NOT_FOUND;
            case "INVALID_INPUT", "SCHEMA_INVALID", "UNSUPPORTED_FORMAT", "PARSE_FAILED", "LIMIT_EXCEEDED" ->
                    ErrorCode.INVALID_ARGUMENT;
            case "GENERATION_CONFLICT" -> ErrorCode.CONFLICT;
            case "NO_READY_GENERATION", "INDEX_NOT_READY" -> ErrorCode.INVALID_STATE;
            case "PATH_DENIED" -> ErrorCode.FORBIDDEN;
            case "RATE_LIMITED", "BUDGET_EXHAUSTED" -> ErrorCode.RATE_LIMITED;
            case "PROVIDER_UNAVAILABLE", "DEADLINE_EXCEEDED" -> ErrorCode.DEPENDENCY_UNAVAILABLE;
            default -> {
                int status = ex.getStatusCode().value();
                if (status == 404) {
                    yield ErrorCode.NOT_FOUND;
                }
                if (status == 409) {
                    yield ErrorCode.CONFLICT;
                }
                if (status == 403) {
                    yield ErrorCode.FORBIDDEN;
                }
                if (status == 422) {
                    yield ErrorCode.INVALID_STATE;
                }
                if (status == 429) {
                    yield ErrorCode.RATE_LIMITED;
                }
                if (status >= 400 && status < 500) {
                    yield ErrorCode.INVALID_ARGUMENT;
                }
                yield ErrorCode.DEPENDENCY_UNAVAILABLE;
            }
        };

        return new ApiException(
                mapped,
                kwMessage,
                List.of(new ErrorDetail("knowledgeweaver", "UPSTREAM_ERROR", kwCode, kwMessage))
        );
    }

    static String sanitizeMessage(String raw) {
        if (raw == null || raw.isBlank()) {
            return "KnowledgeWeaver 请求处理失败";
        }
        String redacted = SECRET_PATTERN.matcher(raw).replaceAll("[REDACTED]");
        return redacted.length() <= 300 ? redacted : redacted.substring(0, 300);
    }
}
