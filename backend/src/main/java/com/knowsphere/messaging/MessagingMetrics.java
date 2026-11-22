package com.knowsphere.messaging;

import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.stereotype.Component;

@Component
public class MessagingMetrics {
    private final Map<PublishResult.Outcome, AtomicLong> confirms = new EnumMap<>(PublishResult.Outcome.class);
    private final AtomicLong outboxDeadLettered = new AtomicLong();
    private final Map<InboundDisposition, AtomicLong> consumed = new EnumMap<>(InboundDisposition.class);

    public MessagingMetrics() {
        for (PublishResult.Outcome o : PublishResult.Outcome.values()) confirms.put(o, new AtomicLong());
        for (InboundDisposition d : InboundDisposition.values()) consumed.put(d, new AtomicLong());
    }

    void recordConfirm(PublishResult.Outcome o) { confirms.get(o).incrementAndGet(); }
    void recordOutboxDeadLettered() { outboxDeadLettered.incrementAndGet(); }
    void recordConsumed(InboundDisposition d) { consumed.get(d).incrementAndGet(); }

    public Map<PublishResult.Outcome, Long> confirmCounts() {
        Map<PublishResult.Outcome, Long> m = new EnumMap<>(PublishResult.Outcome.class);
        confirms.forEach((k, v) -> m.put(k, v.get()));
        return m;
    }

    public Map<InboundDisposition, Long> consumerCounts() {
        Map<InboundDisposition, Long> m = new EnumMap<>(InboundDisposition.class);
        consumed.forEach((k, v) -> m.put(k, v.get()));
        return m;
    }

    public long outboxDeadLettered() { return outboxDeadLettered.get(); }
}