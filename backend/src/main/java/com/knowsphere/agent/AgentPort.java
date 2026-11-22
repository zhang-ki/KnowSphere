package com.knowsphere.agent;

import com.knowsphere.task.ExecutionMode;
import java.util.UUID;

/**
 * Clean replaceable port for dispatching or simulating platform task execution.
 * Decouples KnowSphere domain logic from RabbitMQ or KnowledgeWeaver internals.
 */
public interface AgentPort {

    ExecutionMode executionMode();

    boolean isMockMode();

    String agentContractVersion();

    /**
     * Invoked after the platform Task + OutboxMessage creation transaction commits
     * (or explicitly during manual/scheduled outbox draining).
     */
    void onTaskQueued(UUID taskId, UUID outboxMessageId);
}
