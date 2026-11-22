package com.knowsphere.task;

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
        Instant createdAt
) {
}
