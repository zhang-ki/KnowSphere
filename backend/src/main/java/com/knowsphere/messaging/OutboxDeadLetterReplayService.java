package com.knowsphere.messaging;

import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxService;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.stereotype.Service;

/** Audited replay of DEAD_LETTERED outbox rows (re-queued as PENDING with a fresh attempt budget). */
@Service
public class OutboxDeadLetterReplayService {
    private final OutboxService outboxService;
    private final Clock clock = Clock.systemUTC();
    private final List<ReplayAuditEntry> audit = new CopyOnWriteArrayList<>();

    public OutboxDeadLetterReplayService(OutboxService outboxService) {
        this.outboxService = outboxService;
    }

    public OutboxMessageEntity replay(UUID outboxMessageId, String actor, String reason) {
        if (actor == null || actor.isBlank() || reason == null || reason.isBlank()) {
            throw new IllegalArgumentException("actor and reason are required for replay");
        }
        OutboxMessageEntity m = outboxService.requeueDeadLettered(outboxMessageId, clock.instant())
                .orElseThrow(() -> new IllegalArgumentException("Outbox message not found or not DEAD_LETTERED: " + outboxMessageId));
        audit.add(new ReplayAuditEntry("OUTBOX_DLQ", outboxMessageId.toString(), actor, reason, "REQUEUED", clock.instant()));
        return m;
    }

    public List<ReplayAuditEntry> audit() { return List.copyOf(audit); }
}