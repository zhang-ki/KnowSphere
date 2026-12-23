package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * Compact persisted trace summarizing KnowledgeWeaver explicit intent recognition and dynamic
 * routing decisions for a task. Contains structured telemetry only (no hidden chain-of-thought,
 * credentials, or raw system prompts).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record IntentTraceItem(
        String primaryIntent,
        List<String> secondaryIntents,
        List<String> entities,
        String originalQuery,
        String rewrittenQuery,
        Boolean requiresContext,
        Boolean requiresRetrieval,
        String complexity,
        String executionTier,
        String taskMode,
        Boolean bypassRetrieval,
        Boolean useConversationMemory,
        List<String> suggestedTools,
        List<String> actualTools,
        Boolean fallbackTriggered,
        String fallbackReason,
        Long elapsedMs,
        Integer inputTokens,
        Integer outputTokens,
        String model,
        IntentBudgetItem budget
) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record IntentBudgetItem(
            Integer maxSteps,
            Integer maxToolCalls,
            Integer maxLlmCalls,
            Integer maxTotalTokens
    ) {
    }
}
