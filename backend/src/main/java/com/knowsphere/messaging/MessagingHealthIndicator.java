package com.knowsphere.messaging;

import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.stereotype.Component;

/**
 * Exposes non-sensitive messaging seam status and outbox/DLQ backlog counters to Spring Boot Actuator.
 * Disabled/unconfigured messaging reports UP so platform readiness is unaffected.
 */
@Component("messaging")
public class MessagingHealthIndicator implements HealthIndicator {

    private final MessagingHealthService healthService;

    public MessagingHealthIndicator(MessagingHealthService healthService) {
        this.healthService = healthService;
    }

    @Override
    public Health health() {
        MessagingHealthSnapshot snap = healthService.snapshot();
        return Health.up()
                .withDetail("messagingEnabled", snap.messagingEnabled())
                .withDetail("transportEnabled", snap.transportEnabled())
                .withDetail("outboxBacklogByStatus", snap.outboxBacklogByStatus())
                .withDetail("inboundDeadLetters", snap.inboundDeadLetters())
                .build();
    }
}
