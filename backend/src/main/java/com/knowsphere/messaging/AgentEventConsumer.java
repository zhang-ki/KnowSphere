package com.knowsphere.messaging;

import com.knowsphere.inbox.InboxOutcome;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskTransitionOutcome;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * At-least-once inbound consumer. Idempotency/ordering come from TaskLifecycleService + InboxService.
 * Transient failures are requeued up to consumerMaxDeliveries then dead-lettered; permanent failures
 * (invalid input) go straight to the DLQ. Dead letters can be replayed with an audit entry.
 */
@Service
public class AgentEventConsumer {

    private static final Logger log = LoggerFactory.getLogger(AgentEventConsumer.class);

    private final TaskLifecycleService lifecycle;
    private final KnowSphereMessagingProperties props;
    private final MessagingMetrics metrics;
    private final Clock clock = Clock.systemUTC();
    private final Map<UUID, DeadLetterRecord> deadLetters = new ConcurrentHashMap<>();
    private final List<ReplayAuditEntry> audit = new CopyOnWriteArrayList<>();

    public AgentEventConsumer(TaskLifecycleService lifecycle, KnowSphereMessagingProperties props, MessagingMetrics metrics) {
        this.lifecycle = lifecycle;
        this.props = props;
        this.metrics = metrics;
    }

    /** @param deliveryCount 1-based delivery attempt supplied by the transport. */
    public InboundDisposition onMessage(InboundAgentMessage msg, int deliveryCount) {
        InboundDisposition d = dispatch(msg, deliveryCount);
        metrics.recordConsumed(d);
        return d;
    }

    private InboundDisposition dispatch(InboundAgentMessage msg, int deliveryCount) {
        if (msg == null || msg.messageId() == null || msg.messageId().isBlank()
                || msg.taskId() == null || msg.kind() == null) {
            return deadLetter(msg, "permanent: invalid message", deliveryCount);
        }
        if (msg.kind() == InboundAgentMessage.Kind.COMPLETED && msg.resultDraft() == null) {
            return deadLetter(msg, "permanent: missing resultDraft", deliveryCount);
        }
        try {
            TaskTransitionOutcome out = switch (msg.kind()) {
                case RUNNING -> lifecycle.recordAgentRunning(msg.taskId(), msg.messageId(), msg.occurredAt());
                case COMPLETED -> lifecycle.recordTaskCompleted(msg.taskId(), msg.messageId(), msg.resultDraft(), msg.occurredAt());
                case FAILED -> lifecycle.recordTaskFailed(msg.taskId(), msg.messageId(), msg.errorCode(),
                        msg.errorMessage(), msg.retryable(), msg.occurredAt());
            };
            InboxOutcome o = out.inboxOutcome();
            return switch (o) {
                case PROCESSED -> InboundDisposition.PROCESSED;
                case DUPLICATE_IGNORED -> InboundDisposition.DUPLICATE_IGNORED;
                case REJECTED_STALE_STATE -> InboundDisposition.REJECTED_STALE_STATE;
                case REJECTED_INVALID -> deadLetter(msg, "permanent: rejected invalid", deliveryCount);
            };
        } catch (IllegalArgumentException | NullPointerException ex) {
            return deadLetter(msg, "permanent: " + ex.getClass().getSimpleName(), deliveryCount);
        } catch (RuntimeException ex) {
            if (deliveryCount >= Math.max(1, props.getConsumerMaxDeliveries())) {
                return deadLetter(msg, "transient exhausted: " + ex.getClass().getSimpleName(), deliveryCount);
            }
            return InboundDisposition.REQUEUED_TRANSIENT;
        }
    }

    private InboundDisposition deadLetter(InboundAgentMessage msg, String reason, int deliveries) {
        DeadLetterRecord rec = new DeadLetterRecord(UUID.randomUUID(), msg, reason, deliveries, clock.instant());
        deadLetters.put(rec.id(), rec);
        log.warn("Inbound message dead-lettered id={} reason={}", rec.id(), reason);
        return InboundDisposition.DEAD_LETTERED;
    }

    public List<DeadLetterRecord> deadLetters() {
        return new ArrayList<>(deadLetters.values());
    }

    public int deadLetterCount() { return deadLetters.size(); }

    public List<ReplayAuditEntry> replayAudit() { return List.copyOf(audit); }

    /** Replays a dead letter once (fresh delivery count). Removed from DLQ unless it dead-letters again. */
    public InboundDisposition replay(UUID deadLetterId, String actor, String reason) {
        if (actor == null || actor.isBlank() || reason == null || reason.isBlank()) {
            throw new IllegalArgumentException("actor and reason are required for replay");
        }
        DeadLetterRecord rec = deadLetters.remove(deadLetterId);
        if (rec == null) {
            throw new IllegalArgumentException("Unknown dead letter: " + deadLetterId);
        }
        InboundDisposition d = onMessage(rec.message(), 1);
        audit.add(new ReplayAuditEntry("INBOUND_DLQ", deadLetterId.toString(), actor, reason, d.name(), clock.instant()));
        return d;
    }
}