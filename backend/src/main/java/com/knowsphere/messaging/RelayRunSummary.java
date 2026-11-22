package com.knowsphere.messaging;

public record RelayRunSummary(boolean skippedDisabled, int attempted, int confirmed, int retryScheduled, int deadLettered) {
}