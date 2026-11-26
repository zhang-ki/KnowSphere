package com.knowsphere.agent;

import com.knowsphere.messaging.OutboxRelayService;
import com.knowsphere.task.ExecutionMode;
import java.util.UUID;

/**
 * Real AgentPort implementation for KnowledgeWeaver (kw-external-v1) over RabbitMQ outbox relay.
 */
public class KnowledgeWeaverAgentPort implements AgentPort {

    public static final String CONTRACT_VERSION = "kw-external-v1";

    private final OutboxRelayService outboxRelayService;

    public KnowledgeWeaverAgentPort(OutboxRelayService outboxRelayService) {
        this.outboxRelayService = outboxRelayService;
    }

    @Override
    public ExecutionMode executionMode() {
        return ExecutionMode.KNOWLEDGEWEAVER;
    }

    @Override
    public boolean isMockMode() {
        return false;
    }

    @Override
    public String agentContractVersion() {
        return CONTRACT_VERSION;
    }

    @Override
    public void onTaskQueued(UUID taskId, UUID outboxMessageId) {
        try {
            outboxRelayService.runOnce();
        } catch (RuntimeException ignored) {
            // RelayTicker retries PENDING outbox messages on schedule if immediate dispatch hits a transient fault.
        }
    }
}
