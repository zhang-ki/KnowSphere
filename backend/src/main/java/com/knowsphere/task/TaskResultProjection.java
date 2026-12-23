package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record TaskResultProjection(
        UUID id,
        ResultType resultType,
        String title,
        String summary,
        ResultStatusDetail statusDetail,
        List<String> unansweredItems,
        List<ResultReferenceItem> references,
        String storageRef,
        Instant createdAt,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        List<ToolTraceItem> toolTraces,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        IntentTraceItem intentTrace
) {
    public TaskResultProjection(
            UUID id,
            ResultType resultType,
            String title,
            String summary,
            ResultStatusDetail statusDetail,
            List<String> unansweredItems,
            List<ResultReferenceItem> references,
            String storageRef,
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
                createdAt,
                null,
                null
        );
    }

    public TaskResultProjection(
            UUID id,
            ResultType resultType,
            String title,
            String summary,
            ResultStatusDetail statusDetail,
            List<String> unansweredItems,
            List<ResultReferenceItem> references,
            String storageRef,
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
                createdAt,
                toolTraces,
                null
        );
    }
}
