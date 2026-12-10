package com.knowsphere.messaging;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Declarables;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration
@EnableConfigurationProperties(KnowSphereMessagingProperties.class)
public class MessagingConfiguration {

    @Bean
    @ConditionalOnProperty(prefix = "knowsphere.messaging", name = "transport", havingValue = "amqp")
    public Declarables kwRabbitDeclarables(KnowSphereMessagingProperties props) {
        String exchangeName = props.getExchange().isBlank() ? "knowsphere.agent.exchange" : props.getExchange();
        String inboundQueueName = props.getInboundQueue().isBlank() ? "knowsphere.agent.events" : props.getInboundQueue();
        String dlqName = props.getDeadLetterQueue().isBlank() ? "knowsphere.agent.dlq" : props.getDeadLetterQueue();
        TopicExchange exchange = new TopicExchange(exchangeName, true, false);
        TopicExchange dlx = new TopicExchange("knowsphere.agent.dlx", true, false);
        Queue dlq = QueueBuilder.durable(dlqName).build();
        Queue inboundQueue = QueueBuilder.durable(inboundQueueName)
                .withArgument("x-dead-letter-exchange", "knowsphere.agent.dlx")
                .build();
        Queue commandQueue = QueueBuilder.durable("kw.commands")
                .withArgument("x-dead-letter-exchange", "knowsphere.agent.dlx")
                .build();
        Queue mutationCommandQueue = QueueBuilder.durable("kw.commands.mutations")
                .withArgument("x-dead-letter-exchange", "knowsphere.agent.dlx")
                .build();
        java.util.List<org.springframework.amqp.core.Declarable> declarables = new java.util.ArrayList<>();
        declarables.add(exchange);
        declarables.add(dlx);
        declarables.add(dlq);
        declarables.add(inboundQueue);
        declarables.add(commandQueue);
        declarables.add(mutationCommandQueue);
        declarables.add(BindingBuilder.bind(dlq).to(dlx).with("#"));
        declarables.add(BindingBuilder.bind(inboundQueue).to(exchange).with("kw.event.#"));
        declarables.add(BindingBuilder.bind(commandQueue).to(exchange).with("kw.command.task.#"));
        declarables.add(BindingBuilder.bind(mutationCommandQueue).to(exchange).with("kw.command.resource.#"));
        String configuredRoutingKey = props.getRoutingKey();
        if (configuredRoutingKey != null
                && !configuredRoutingKey.isBlank()
                && !configuredRoutingKey.startsWith("kw.command.task.")
                && !configuredRoutingKey.startsWith("kw.command.resource.")) {
            declarables.add(BindingBuilder.bind(commandQueue).to(exchange).with(configuredRoutingKey));
        }
        return new Declarables(declarables);
    }

    @Bean
    @ConditionalOnProperty(prefix = "knowsphere.messaging", name = "transport", havingValue = "amqp")
    public OutboxTransportPort rabbitMqOutboxTransport(
            KnowSphereMessagingProperties props,
            RabbitTemplate rabbitTemplate,
            ObjectMapper objectMapper,
            com.knowsphere.task.TaskRepository taskRepository,
            com.knowsphere.task.TaskResultRepository taskResultRepository,
            com.knowsphere.session.SessionRepository sessionRepository,
            SessionContextSummaryService sessionContextSummaryService,
            com.knowsphere.resource.ResourceRepository resourceRepository,
            com.knowsphere.task.ResultReferenceRepository resultReferenceRepository
    ) {
        return new RabbitMqOutboxTransport(
                props,
                rabbitTemplate,
                objectMapper,
                taskRepository,
                taskResultRepository,
                sessionRepository,
                sessionContextSummaryService,
                resourceRepository,
                resultReferenceRepository
        );
    }

    @Bean
    @ConditionalOnProperty(prefix = "knowsphere.messaging", name = "transport", havingValue = "amqp")
    public RabbitMqAgentEventListener rabbitMqAgentEventListener(
            AgentEventConsumer consumer,
            ObjectMapper objectMapper
    ) {
        return new RabbitMqAgentEventListener(consumer, objectMapper);
    }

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