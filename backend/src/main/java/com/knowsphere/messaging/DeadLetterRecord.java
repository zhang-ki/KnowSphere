package com.knowsphere.messaging;

import java.time.Instant;
import java.util.UUID;

public record DeadLetterRecord(UUID id, InboundAgentMessage message, String reason, int deliveries, Instant deadLetteredAt) {
}