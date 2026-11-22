package com.knowsphere.task;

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
        Instant createdAt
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
                entity.getAgentContractVersion(),
                entity.getAgentContractVersion(),
                projection.createdAt()
        );
    }
}
