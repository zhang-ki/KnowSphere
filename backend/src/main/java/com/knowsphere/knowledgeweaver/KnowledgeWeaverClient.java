package com.knowsphere.knowledgeweaver;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;

/**
 * Port for synchronous local HTTP calls from KnowSphere backend to KnowledgeWeaver FastAPI ({@code /v1/*}).
 */
public interface KnowledgeWeaverClient {

    boolean isConfigured();

    List<JsonNode> listSources(String corpusId, String originType);

    JsonNode registerGitHubSource(Map<String, Object> body);

    JsonNode refreshSource(String kwSourceId, Map<String, Object> body);
    JsonNode getJob(String jobId);

    default JsonNode getJob(String jobId, String corpusId) {
        return getJob(jobId);
    }

    default JsonNode listSourceRevisions(String kwSourceId, String corpusId, String branch, String commitPrefix, int limit) {
        return listSourceRevisions(kwSourceId, corpusId, branch, commitPrefix, null, null, 0, limit);
    }

    JsonNode listSourceRevisions(
            String kwSourceId,
            String corpusId,
            String branch,
            String commitPrefix,
            String since,
            String until,
            int offset,
            int limit
    );

    JsonNode diffSourceVersions(String kwSourceId, Map<String, Object> body);

    JsonNode getOutline(String corpusId, String kwSourceId, String path, String revisionId, int maxDepth, int limit);

    JsonNode readContext(Map<String, Object> body);

    JsonNode grepText(Map<String, Object> body);

    JsonNode traceCallGraph(
            String corpusId,
            String kwSourceId,
            String symbol,
            String revisionId,
            String direction,
            int maxDepth
    );
}
