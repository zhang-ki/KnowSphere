package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;
import java.util.Map;

/**
 * Compact persisted trace item representing a single KnowledgeWeaver native Function Calling
 * tool invocation across all 13 supported tools.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ToolTraceItem(
        Integer step,
        Integer turn,
        String toolName,
        Map<String, Object> arguments,
        Integer hitCount,
        List<String> offeredEvidenceIds,
        Integer newEvidenceCount,
        Long elapsedMs,
        String errorCode,
        String stopReason,
        List<RetrievalCandidate> retrievalCandidates
) {
    public record RetrievalCandidate(String referenceId, int rank, boolean neighbor,
                                     Map<String, Integer> channels, Double rerankScore) {}

    public ToolTraceItem(Integer step, Integer turn, String toolName, Map<String, Object> arguments,
                         Integer hitCount, List<String> offeredEvidenceIds, Integer newEvidenceCount,
                         Long elapsedMs, String errorCode, String stopReason) {
        this(step, turn, toolName, arguments, hitCount, offeredEvidenceIds, newEvidenceCount,
                elapsedMs, errorCode, stopReason, null);
    }
}
