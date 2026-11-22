package com.knowsphere.messaging;

import com.knowsphere.outbox.OutboxMessageRepository;
import com.knowsphere.outbox.OutboxStatus;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class MessagingHealthService {
    private final KnowSphereMessagingProperties props;
    private final OutboxTransportPort transport;
    private final OutboxMessageRepository repository;
    private final MessagingMetrics metrics;
    private final AgentEventConsumer consumer;

    public MessagingHealthService(KnowSphereMessagingProperties props, OutboxTransportPort transport,
                                  OutboxMessageRepository repository, MessagingMetrics metrics, AgentEventConsumer consumer) {
        this.props = props;
        this.transport = transport;
        this.repository = repository;
        this.metrics = metrics;
        this.consumer = consumer;
    }

    public MessagingHealthSnapshot snapshot() {
        Map<String, Long> backlog = new LinkedHashMap<>();
        for (OutboxStatus s : OutboxStatus.values()) {
            backlog.put(s.name(), repository.countByStatus(s));
        }
        return new MessagingHealthSnapshot(props.isEnabled(), props.isEnabled() && transport.isEnabled(),
                backlog, metrics.confirmCounts(), metrics.consumerCounts(), consumer.deadLetterCount());
    }
}