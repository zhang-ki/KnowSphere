package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record TaskResultResponse(
        UUID id,
        UUID taskId,
        ResultType resultType,
        String title,
        String summary,
        ResultStatusDetail statusDetail,
        List<String> unansweredItems,
        List<ResultReferenceItem> references,
        String storageRef,
        ExecutionMode executionMode,
        boolean isMockResult,
        String contractStatus,
        String agentContractVersion,
        Instant createdAt,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        List<ToolTraceItem> toolTraces,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        IntentTraceItem intentTrace
) {
    public static TaskResultResponse from(TaskResultProjection projection, UUID taskId, TaskResultEntity entity) {
        return new TaskResultResponse(
                projection.id(),
                taskId,
                projection.resultType(),
                projection.title(),
                projection.summary(),
                projection.statusDetail(),
                projection.unansweredItems(),
                projection.references(),
                projection.storageRef(),
                entity.getExecutionMode(),
                entity.isMockResult(),
                resolveContractStatus(entity),
                entity.getAgentContractVersion(),
                projection.createdAt(),
                projection.toolTraces(),
                projection.intentTrace()
        );
    }

    static String resolveContractStatus(TaskResultEntity entity) {
        if (entity.getExecutionMode() == ExecutionMode.KNOWLEDGEWEAVER
                && !entity.isMockResult()
                && entity.getAgentContractVersion() != null
                && !entity.getAgentContractVersion().isBlank()
                && !"NONE/TBD".equals(entity.getAgentContractVersion())) {
            return "CONFIRMED_BOTH";
        }
        return "NONE/TBD";
    }
}
