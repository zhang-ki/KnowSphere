package com.knowsphere.messaging;

import com.knowsphere.inbox.InboxOutcome;
import com.knowsphere.resource.ResourceSyncStateService;
import com.knowsphere.session.SessionRepository;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskRepository;
import com.knowsphere.task.TaskTransitionOutcome;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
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
    private final TaskRepository taskRepository;
    private final SessionRepository sessionRepository;
    private final SessionContextSummaryService sessionContextSummaryService;
    private final ResourceSyncStateService resourceSyncStateService;
    private final Clock clock = Clock.systemUTC();
    private final Map<UUID, DeadLetterRecord> deadLetters = new ConcurrentHashMap<>();
    private final List<ReplayAuditEntry> audit = new CopyOnWriteArrayList<>();

    public AgentEventConsumer(TaskLifecycleService lifecycle, KnowSphereMessagingProperties props, MessagingMetrics metrics) {
        this(lifecycle, props, metrics, null, null, null, null);
    }

    @Autowired
    public AgentEventConsumer(
            TaskLifecycleService lifecycle,
            KnowSphereMessagingProperties props,
            MessagingMetrics metrics,
            TaskRepository taskRepository,
            SessionRepository sessionRepository,
            SessionContextSummaryService sessionContextSummaryService,
            ResourceSyncStateService resourceSyncStateService
    ) {
        this.lifecycle = lifecycle;
        this.props = props;
        this.metrics = metrics;
        this.taskRepository = taskRepository;
        this.sessionRepository = sessionRepository;
        this.sessionContextSummaryService = sessionContextSummaryService;
        this.resourceSyncStateService = resourceSyncStateService;
    }

    /** @param deliveryCount 1-based delivery attempt supplied by the transport. */
    public InboundDisposition onMessage(InboundAgentMessage msg, int deliveryCount) {
        InboundDisposition d = dispatch(msg, deliveryCount);
        metrics.recordConsumed(d);
        return d;
    }

    private InboundDisposition dispatch(InboundAgentMessage msg, int deliveryCount) {
        if (msg == null || msg.messageId() == null || msg.messageId().isBlank() || msg.kind() == null) {
            return deadLetter(msg, "permanent: invalid message", deliveryCount);
        }
        if (msg.kind() == InboundAgentMessage.Kind.RESOURCE_SYNCING
                || msg.kind() == InboundAgentMessage.Kind.RESOURCE_SYNCED
                || msg.kind() == InboundAgentMessage.Kind.RESOURCE_SYNC_FAILED) {
            return dispatchResourceSyncEvent(msg, deliveryCount);
        }
        if (msg.taskId() == null) {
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
                case RESOURCE_SYNCING, RESOURCE_SYNCED, RESOURCE_SYNC_FAILED -> throw new IllegalStateException("Handled above");
            };
            InboxOutcome o = out.inboxOutcome();
            if (o == InboxOutcome.PROCESSED && msg.kind() == InboundAgentMessage.Kind.COMPLETED) {
                persistCompressedSessionSummary(msg);
            }
            return mapInboxOutcome(o, msg, deliveryCount);
        } catch (IllegalArgumentException | NullPointerException ex) {
            return deadLetter(msg, "permanent: " + ex.getClass().getSimpleName(), deliveryCount);
        } catch (RuntimeException ex) {
            if (deliveryCount >= Math.max(1, props.getConsumerMaxDeliveries())) {
                return deadLetter(msg, "transient exhausted: " + ex.getClass().getSimpleName(), deliveryCount);
            }
            return InboundDisposition.REQUEUED_TRANSIENT;
        }
    }

    private InboundDisposition dispatchResourceSyncEvent(InboundAgentMessage msg, int deliveryCount) {
        if (msg.resourceId() == null || msg.spaceId() == null) {
            return deadLetter(msg, "permanent: missing resourceId or spaceId", deliveryCount);
        }
        if (resourceSyncStateService == null) {
            return InboundDisposition.PROCESSED;
        }
        try {
            if (msg.kind() == InboundAgentMessage.Kind.RESOURCE_SYNCING) {
                InboxOutcome outcome = resourceSyncStateService.recordInboundResourceSyncingEvent(
                        msg.messageId(),
                        msg.resourceId(),
                        msg.spaceId(),
                        msg.kwSourceId(),
                        msg.occurredAt()
                );
                return mapInboxOutcome(outcome, msg, deliveryCount);
            }
            boolean succeeded = msg.kind() == InboundAgentMessage.Kind.RESOURCE_SYNCED;
            InboxOutcome outcome = resourceSyncStateService.recordInboundResourceSyncEvent(
                    msg.messageId(),
                    msg.resourceId(),
                    msg.spaceId(),
                    succeeded,
                    msg.kwSourceId(),
                    msg.commitSha(),
                    msg.errorCode(),
                    msg.errorMessage(),
                    msg.occurredAt()
            );
            return mapInboxOutcome(outcome, msg, deliveryCount);
        } catch (IllegalArgumentException | NullPointerException ex) {
            return deadLetter(msg, "permanent: " + ex.getClass().getSimpleName(), deliveryCount);
        } catch (RuntimeException ex) {
            if (deliveryCount >= Math.max(1, props.getConsumerMaxDeliveries())) {
                return deadLetter(msg, "transient exhausted: " + ex.getClass().getSimpleName(), deliveryCount);
            }
            return InboundDisposition.REQUEUED_TRANSIENT;
        }
    }

    private InboundDisposition mapInboxOutcome(InboxOutcome o, InboundAgentMessage msg, int deliveryCount) {
        return switch (o) {
            case PROCESSED -> InboundDisposition.PROCESSED;
            case DUPLICATE_IGNORED -> InboundDisposition.DUPLICATE_IGNORED;
            case REJECTED_STALE_STATE -> InboundDisposition.REJECTED_STALE_STATE;
            case REJECTED_INVALID -> deadLetter(msg, "permanent: rejected invalid", deliveryCount);
        };
    }

    private void persistCompressedSessionSummary(InboundAgentMessage msg) {
        if (taskRepository == null
                || (sessionRepository == null && sessionContextSummaryService == null)
                || msg.conversationSummary() == null
                || msg.conversationSummary().isBlank()) {
            return;
        }
        try {
            String normalized = SessionContextCompactor.normalizeSummary(msg.conversationSummary());
            if (normalized.isEmpty()) {
                return;
            }
            int incomingTurns = msg.summaryCoveredTurns() != null ? Math.max(0, msg.summaryCoveredTurns()) : 0;
            taskRepository.findById(msg.taskId()).ifPresent(task -> {
                if (task.getSessionId() == null) {
                    return;
                }
                if (sessionContextSummaryService != null) {
                    sessionContextSummaryService.persistSummary(
                            task.getSessionId(),
                            normalized,
                            msg.summaryCoveredUntil(),
                            incomingTurns,
                            clock.instant()
                    );
                } else if (sessionRepository != null) {
                    sessionRepository.findById(task.getSessionId()).ifPresent(session -> {
                        Instant existingCovered = session.getSummaryCoveredUntil();
                        Instant incomingCovered = msg.summaryCoveredUntil();
                        if (existingCovered != null
                                && incomingCovered != null
                                && incomingCovered.isBefore(existingCovered)) {
                            return;
                        }
                        Instant effectiveCovered = incomingCovered != null ? incomingCovered : existingCovered;
                        int effectiveTurns = Math.max(session.getSummaryCoveredTurns(), incomingTurns);
                        session.updateContextSummary(
                                normalized,
                                effectiveCovered,
                                effectiveTurns,
                                clock.instant()
                        );
                        sessionRepository.saveAndFlush(session);
                    });
                }
            });
        } catch (RuntimeException ex) {
            log.warn("Failed to persist compressed session summary for task {}: {}", msg.taskId(), ex.getMessage());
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