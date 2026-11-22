package com.knowsphere.agent;

import com.knowsphere.task.ExecutionMode;
import java.util.UUID;

public class UnboundAgentPort implements AgentPort {

    @Override
    public ExecutionMode executionMode() {
        return ExecutionMode.UNBOUND;
    }

    @Override
    public boolean isMockMode() {
        return false;
    }

    @Override
    public String agentContractVersion() {
        return "NONE/TBD";
    }

    @Override
    public void onTaskQueued(UUID taskId, UUID outboxMessageId) {
        // Leaves task in QUEUED and outbox message in PENDING until an external dispatcher is bound.
    }
}
