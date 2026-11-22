package com.knowsphere.messaging;

import java.time.Instant;

public record ReplayAuditEntry(String target, String targetId, String actor, String reason, String resultSummary, Instant at) {
}