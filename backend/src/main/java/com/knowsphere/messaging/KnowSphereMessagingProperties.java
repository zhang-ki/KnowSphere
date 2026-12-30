package com.knowsphere.messaging;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Platform-side messaging configuration. Disabled by default; when disabled or
 * unconfigured nothing leaves the process. Exchange/queue/routing values come
 * from configuration (see contracts/knowledgeweaver/kw-external-v1.md).
 */
@ConfigurationProperties(prefix = "knowsphere.messaging")
public class KnowSphereMessagingProperties {

    private static final Logger log = LoggerFactory.getLogger(KnowSphereMessagingProperties.class);

    private boolean enabled = false;
    /** none | in-memory | amqp */
    private String transport = "none";
    private String exchange = "";
    private String routingKey = "";
    private String inboundQueue = "";
    private String deadLetterQueue = "";
    private Duration confirmTimeout = Duration.ofSeconds(5);
    private Duration baseBackoff = Duration.ofSeconds(2);
    private Duration maxBackoff = Duration.ofMinutes(5);
    private int batchSize = 50;
    private int consumerMaxDeliveries = 3;
    private Duration relayInterval = Duration.ofSeconds(5);
    private String internalSyncToken = "";
    private String internalSyncTokenFile = "";

    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public String getTransport() { return transport; }
    public void setTransport(String transport) { this.transport = transport; }
    public String getExchange() { return exchange; }
    public void setExchange(String exchange) { this.exchange = exchange; }
    public String getRoutingKey() { return routingKey; }
    public void setRoutingKey(String routingKey) { this.routingKey = routingKey; }
    public String getInboundQueue() { return inboundQueue; }
    public void setInboundQueue(String inboundQueue) { this.inboundQueue = inboundQueue; }
    public String getDeadLetterQueue() { return deadLetterQueue; }
    public void setDeadLetterQueue(String deadLetterQueue) { this.deadLetterQueue = deadLetterQueue; }
    public Duration getConfirmTimeout() { return confirmTimeout; }
    public void setConfirmTimeout(Duration confirmTimeout) { this.confirmTimeout = confirmTimeout; }
    public Duration getBaseBackoff() { return baseBackoff; }
    public void setBaseBackoff(Duration baseBackoff) { this.baseBackoff = baseBackoff; }
    public Duration getMaxBackoff() { return maxBackoff; }
    public void setMaxBackoff(Duration maxBackoff) { this.maxBackoff = maxBackoff; }
    public int getBatchSize() { return batchSize; }
    public void setBatchSize(int batchSize) { this.batchSize = batchSize; }
    public int getConsumerMaxDeliveries() { return consumerMaxDeliveries; }
    public void setConsumerMaxDeliveries(int consumerMaxDeliveries) { this.consumerMaxDeliveries = consumerMaxDeliveries; }
    public Duration getRelayInterval() { return relayInterval; }
    public void setRelayInterval(Duration relayInterval) { this.relayInterval = relayInterval; }
    public String getInternalSyncToken() { return internalSyncToken; }
    public void setInternalSyncToken(String internalSyncToken) { this.internalSyncToken = internalSyncToken; }
    public String getInternalSyncTokenFile() { return internalSyncTokenFile; }
    public void setInternalSyncTokenFile(String internalSyncTokenFile) { this.internalSyncTokenFile = internalSyncTokenFile; }

    /**
     * Resolves the configured internal sync token in priority order:
     * explicit property/env value first, then UTF-8 token file (stripping optional BOM).
     * Fail-closed: returns empty string if missing, unreadable, or blank.
     */
    public String resolveInternalSyncToken() {
        String direct = stripBomAndTrim(internalSyncToken);
        if (!direct.isEmpty()) {
            return direct;
        }
        String filePath = stripBomAndTrim(internalSyncTokenFile);
        if (filePath.isEmpty()) {
            return "";
        }
        try {
            Path path = Path.of(filePath);
            if (!Files.isRegularFile(path) || !Files.isReadable(path)) {
                return "";
            }
            return stripBomAndTrim(Files.readString(path, StandardCharsets.UTF_8));
        } catch (IOException | RuntimeException ex) {
            log.warn("Failed to read internal sync token file {}: {}", filePath, ex.getClass().getSimpleName());
            return "";
        }
    }

    private static String stripBomAndTrim(String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        while (!trimmed.isEmpty() && trimmed.charAt(0) == '\uFEFF') {
            trimmed = trimmed.substring(1).trim();
        }
        return trimmed;
    }

    public boolean isOutboundTargetConfigured() {
        return exchange != null && !exchange.isBlank() && routingKey != null && !routingKey.isBlank();
    }

    /** Bounded exponential backoff: base * 2^(attempt-1), capped at maxBackoff. */
    public Duration backoffForAttempt(int attemptNumber) {
        int exp = Math.max(0, Math.min(attemptNumber - 1, 20));
        long millis = baseBackoff.toMillis() * (1L << exp);
        return Duration.ofMillis(Math.min(millis, maxBackoff.toMillis()));
    }
}