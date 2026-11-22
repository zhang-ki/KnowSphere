package com.knowsphere.messaging;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration
@EnableConfigurationProperties(KnowSphereMessagingProperties.class)
public class MessagingConfiguration {

    @Bean
    @ConditionalOnMissingBean(OutboxTransportPort.class)
    public OutboxTransportPort outboxTransportPort() {
        return new NoopOutboxTransport();
    }

    @Configuration
    @EnableScheduling
    @ConditionalOnProperty(prefix = "knowsphere.messaging", name = "enabled", havingValue = "true")
    static class RelaySchedulingConfiguration {
        @Bean
        RelayTicker relayTicker(OutboxRelayService relay) {
            return new RelayTicker(relay);
        }
    }

    static class RelayTicker {
        private final OutboxRelayService relay;
        RelayTicker(OutboxRelayService relay) { this.relay = relay; }

        @Scheduled(fixedDelayString = "${knowsphere.messaging.relay-interval:5s}")
        void tick() { relay.runOnce(); }
    }
}