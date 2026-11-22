package com.knowsphere.task;

import com.knowsphere.inbox.InboxOutcome;

public record TaskTransitionOutcome(
        InboxOutcome inboxOutcome,
        TaskStatus currentStatus,
        String latestEventId
) {
}
