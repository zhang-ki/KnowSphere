package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@JsonIgnoreProperties(ignoreUnknown = true)
public record TaskResultDraft(
        UUID id,
        ResultType resultType,
        String title,
        String summary,
        ResultStatusDetail statusDetail,
        List<String> unansweredItems,
        List<ResultReferenceDraft> references,
        String storageRef,
        ExecutionMode executionMode,
        boolean isMockResult,
        String agentContractVersion,
        Instant createdAt,
        List<ToolTraceItem> toolTraces,
        IntentTraceItem intentTrace
) {
    public TaskResultDraft(
            UUID id,
            ResultType resultType,
            String title,
            String summary,
            ResultStatusDetail statusDetail,
            List<String> unansweredItems,
            List<ResultReferenceDraft> references,
            String storageRef,
            ExecutionMode executionMode,
            boolean isMockResult,
            String agentContractVersion,
            Instant createdAt
    ) {
        this(
                id,
                resultType,
                title,
                summary,
                statusDetail,
                unansweredItems,
                references,
                storageRef,
                executionMode,
                isMockResult,
                agentContractVersion,
                createdAt,
                null,
                null
        );
    }

    public TaskResultDraft(
            UUID id,
            ResultType resultType,
            String title,
            String summary,
            ResultStatusDetail statusDetail,
            List<String> unansweredItems,
            List<ResultReferenceDraft> references,
            String storageRef,
            ExecutionMode executionMode,
            boolean isMockResult,
            String agentContractVersion,
            Instant createdAt,
            List<ToolTraceItem> toolTraces
    ) {
        this(
                id,
                resultType,
                title,
                summary,
                statusDetail,
                unansweredItems,
                references,
                storageRef,
                executionMode,
                isMockResult,
                agentContractVersion,
                createdAt,
                toolTraces,
                null
        );
    }
}
