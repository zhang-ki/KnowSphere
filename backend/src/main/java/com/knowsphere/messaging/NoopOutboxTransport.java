package com.knowsphere.messaging;

/** Safe default: nothing is published, no data egress. */
public class NoopOutboxTransport implements OutboxTransportPort {
    @Override
    public boolean isEnabled() { return false; }

    @Override
    public PublishResult publish(PlatformMessageEnvelope envelope) {
        throw new IllegalStateException("Messaging transport is disabled");
    }
}