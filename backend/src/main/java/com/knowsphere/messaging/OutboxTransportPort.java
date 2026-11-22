package com.knowsphere.messaging;

/** Outbound transport seam (publisher-confirm semantics). Implementations must not throw for broker verdicts. */
public interface OutboxTransportPort {
    boolean isEnabled();

    PublishResult publish(PlatformMessageEnvelope envelope);
}