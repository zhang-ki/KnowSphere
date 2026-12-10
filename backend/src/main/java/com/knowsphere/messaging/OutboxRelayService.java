package com.knowsphere.messaging;

import com.knowsphere.outbox.OutboxMessageEntity;
import com.knowsphere.outbox.OutboxMessageRepository;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.outbox.OutboxStatus;
import com.knowsphere.task.TaskLifecycleService;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Publishes due outbox rows through {@link OutboxTransportPort}. Broker ACK confirms dispatch;
 * a correlated KW start event can confirm it if the reply arrives first. Publish failures
 * schedule bounded exponential retry and finally DEAD_LETTERED. Duplicate confirms are
 * idempotent via TaskLifecycleService/Inbox.
 */
@Service
public class OutboxRelayService {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelayService.class);

    private final KnowSphereMessagingProperties props;
    private final OutboxTransportPort transport;
    private final OutboxMessageRepository repository;
    private final OutboxService outboxService;
    private final TaskLifecycleService taskLifecycleService;
    private final MessagingMetrics metrics;
    private final Clock clock;
    private final Object relayLock = new Object();

    @org.springframework.beans.factory.annotation.Autowired
    public OutboxRelayService(
            KnowSphereMessagingProperties props,
            OutboxTransportPort transport,
            OutboxMessageRepository repository,
            OutboxService outboxService,
            TaskLifecycleService taskLifecycleService,
            MessagingMetrics metrics
    ) {
        this(props, transport, repository, outboxService, taskLifecycleService, metrics, Clock.systemUTC());
    }

    public OutboxRelayService(
            KnowSphereMessagingProperties props,
            OutboxTransportPort transport,
            OutboxMessageRepository repository,
            OutboxService outboxService,
            TaskLifecycleService taskLifecycleService,
            MessagingMetrics metrics,
            Clock clock
    ) {
        this.props = props;
        this.transport = transport;
        this.repository = repository;
        this.outboxService = outboxService;
        this.taskLifecycleService = taskLifecycleService;
        this.metrics = metrics;
        this.clock = clock;
    }

    public RelayRunSummary runOnce() {
        if (!props.isEnabled() || !transport.isEnabled()) {
            return new RelayRunSummary(true, 0, 0, 0, 0);
        }
        synchronized (relayLock) {
            Instant now = clock.instant();
            List<OutboxMessageEntity> due = findDue(now);
            int attempted = 0, confirmed = 0, retry = 0, dead = 0;
            for (OutboxMessageEntity m : due) {
                if (attempted >= Math.max(1, props.getBatchSize())) {
                    break;
                }
                attempted++;
                PublishResult result = publishSafely(PlatformMessageEnvelope.from(m));
                metrics.recordConfirm(result.outcome());
                if (result.outcome() == PublishResult.Outcome.ACK) {
                    if ("TASK".equals(m.getAggregateType())) {
                        taskLifecycleService.recordBrokerPublishConfirmation(
                                m.getAggregateId(), m.getId(), PlatformMessageEnvelope.messageIdFor(m.getId()), now);
                    } else {
                        outboxService.markPublished(m.getId(), now);
                    }
                    confirmed++;
                } else {
                    String summary = result.outcome() + (result.detail() == null ? "" : ": " + result.detail());
                    var updated = outboxService.markPublishFailure(
                            m.getId(), summary, props.backoffForAttempt(m.getAttemptCount() + 1), now);
                    if (updated.isPresent() && updated.get().getStatus() == OutboxStatus.DEAD_LETTERED) {
                        dead++;
                        metrics.recordOutboxDeadLettered();
                        log.warn("Outbox message {} dead-lettered after {} attempts ({})",
                                m.getId(), updated.get().getAttemptCount(), result.outcome());
                    } else {
                        retry++;
                    }
                }
            }
            return new RelayRunSummary(false, attempted, confirmed, retry, dead);
        }
    }

    protected List<OutboxMessageEntity> findDue(Instant now) {
        return repository.findDueMessages(List.of(OutboxStatus.PENDING, OutboxStatus.FAILED), now);
    }

    private PublishResult publishSafely(PlatformMessageEnvelope envelope) {
        try {
            PublishResult r = transport.publish(envelope);
            return r == null ? PublishResult.of(PublishResult.Outcome.NACK, "null result") : r;
        } catch (RuntimeException ex) {
            return PublishResult.of(PublishResult.Outcome.TIMEOUT, "transport error: " + ex.getClass().getSimpleName());
        }
    }
}
