package com.knowsphere.task;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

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
        Instant createdAt
) {
}
