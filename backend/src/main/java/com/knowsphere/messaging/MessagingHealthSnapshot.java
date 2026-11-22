package com.knowsphere.messaging;

import java.util.Map;

public record MessagingHealthSnapshot(
        boolean messagingEnabled,
        boolean transportEnabled,
        Map<String, Long> outboxBacklogByStatus,
        Map<PublishResult.Outcome, Long> confirmCounts,
        Map<InboundDisposition, Long> consumerCounts,
        long inboundDeadLetters
) {
}