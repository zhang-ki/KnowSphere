package com.knowsphere.agent;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "knowsphere.agent")
public class AgentProperties {

    /**
     * Execution mode: "fake" (default for local/test MVP), "unbound", or "knowledgeweaver" / "real".
     */
    private String mode = "fake";

    /**
     * Whether FakeAgentPort automatically leaves newly created tasks in QUEUED
     * ("queued", default so POST /api/v1/tasks returns QUEUED per OpenAPI) or
     * auto-progresses when simulate is invoked.
     */
    private boolean autoSimulateOnCreate = false;

    public String getMode() {
        return mode;
    }

    public void setMode(String mode) {
        this.mode = mode;
    }

    public boolean isAutoSimulateOnCreate() {
        return autoSimulateOnCreate;
    }

    public void setAutoSimulateOnCreate(boolean autoSimulateOnCreate) {
        this.autoSimulateOnCreate = autoSimulateOnCreate;
    }
}
