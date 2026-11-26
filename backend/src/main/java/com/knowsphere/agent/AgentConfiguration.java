package com.knowsphere.agent;

import com.knowsphere.messaging.OutboxRelayService;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceVersionRepository;
import com.knowsphere.task.TaskKnowledgeBaseRepository;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskRepository;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

@Configuration
@EnableConfigurationProperties(AgentProperties.class)
public class AgentConfiguration {

    @Bean
    public FakeAgentPort fakeAgentPort(
            AgentProperties properties,
            TaskRepository taskRepository,
            TaskKnowledgeBaseRepository taskKnowledgeBaseRepository,
            ResourceRepository resourceRepository,
            ResourceVersionRepository resourceVersionRepository,
            TaskLifecycleService taskLifecycleService
    ) {
        return new FakeAgentPort(
                properties,
                taskRepository,
                taskKnowledgeBaseRepository,
                resourceRepository,
                resourceVersionRepository,
                taskLifecycleService
        );
    }

    @Bean
    @Primary
    public AgentPort agentPort(
            AgentProperties properties,
            FakeAgentPort fakeAgentPort,
            OutboxRelayService outboxRelayService
    ) {
        String mode = properties.getMode() == null ? "fake" : properties.getMode().trim().toLowerCase();
        if ("unbound".equals(mode)) {
            return new UnboundAgentPort();
        }
        if ("knowledgeweaver".equals(mode) || "real".equals(mode)) {
            return new KnowledgeWeaverAgentPort(outboxRelayService);
        }
        return fakeAgentPort;
    }
}
