package com.knowsphere.task;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "task_results")
public class TaskResultEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "task_id", nullable = false, updatable = false)
    private UUID taskId;

    @Column(name = "space_id", nullable = false, updatable = false)
    private UUID spaceId;

    @Enumerated(EnumType.STRING)
    @Column(name = "result_type", nullable = false, length = 32, updatable = false)
    private ResultType resultType;

    @Column(name = "title", length = 255, updatable = false)
    private String title;

    @Column(name = "summary", nullable = false, length = 8192, updatable = false)
    private String summary;

    @Enumerated(EnumType.STRING)
    @Column(name = "status_detail", nullable = false, length = 32, updatable = false)
    private ResultStatusDetail statusDetail;

    @Column(name = "unanswered_items_json", nullable = false, length = 4096, updatable = false)
    private String unansweredItemsJson;

    @Column(name = "storage_ref", length = 255, updatable = false)
    private String storageRef;

    @Enumerated(EnumType.STRING)
    @Column(name = "execution_mode", nullable = false, length = 32, updatable = false)
    private ExecutionMode executionMode;

    @Column(name = "is_mock_result", nullable = false, updatable = false)
    private boolean isMockResult;

    @Column(name = "agent_contract_version", nullable = false, length = 64, updatable = false)
    private String agentContractVersion;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "tool_traces_json", length = 65536, updatable = false)
    private String toolTracesJson;

    @Column(name = "intent_trace_json", length = 16384, updatable = false)
    private String intentTraceJson;

    protected TaskResultEntity() {
    }

    public TaskResultEntity(
            UUID id,
            UUID taskId,
            UUID spaceId,
            ResultType resultType,
            String title,
            String summary,
            ResultStatusDetail statusDetail,
            String unansweredItemsJson,
            String storageRef,
            ExecutionMode executionMode,
            boolean isMockResult,
            String agentContractVersion,
            Instant createdAt
    ) {
        this(
                id,
                taskId,
                spaceId,
                resultType,
                title,
                summary,
                statusDetail,
                unansweredItemsJson,
                storageRef,
                executionMode,
                isMockResult,
                agentContractVersion,
                createdAt,
                null,
                null
        );
    }

    public TaskResultEntity(
            UUID id,
            UUID taskId,
            UUID spaceId,
            ResultType resultType,
            String title,
            String summary,
            ResultStatusDetail statusDetail,
            String unansweredItemsJson,
            String storageRef,
            ExecutionMode executionMode,
            boolean isMockResult,
            String agentContractVersion,
            Instant createdAt,
            String toolTracesJson
    ) {
        this(
                id,
                taskId,
                spaceId,
                resultType,
                title,
                summary,
                statusDetail,
                unansweredItemsJson,
                storageRef,
                executionMode,
                isMockResult,
                agentContractVersion,
                createdAt,
                toolTracesJson,
                null
        );
    }

    public TaskResultEntity(
            UUID id,
            UUID taskId,
            UUID spaceId,
            ResultType resultType,
            String title,
            String summary,
            ResultStatusDetail statusDetail,
            String unansweredItemsJson,
            String storageRef,
            ExecutionMode executionMode,
            boolean isMockResult,
            String agentContractVersion,
            Instant createdAt,
            String toolTracesJson,
            String intentTraceJson
    ) {
        this.id = id;
        this.taskId = taskId;
        this.spaceId = spaceId;
        this.resultType = resultType;
        this.title = title;
        this.summary = summary;
        this.statusDetail = statusDetail;
        this.unansweredItemsJson = unansweredItemsJson;
        this.storageRef = storageRef;
        this.executionMode = executionMode;
        this.isMockResult = isMockResult;
        this.agentContractVersion = agentContractVersion;
        this.createdAt = createdAt;
        this.toolTracesJson = toolTracesJson;
        this.intentTraceJson = intentTraceJson;
    }

    public UUID getId() {
        return id;
    }

    public UUID getTaskId() {
        return taskId;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public ResultType getResultType() {
        return resultType;
    }

    public String getTitle() {
        return title;
    }

    public String getSummary() {
        return summary;
    }

    public ResultStatusDetail getStatusDetail() {
        return statusDetail;
    }

    public String getUnansweredItemsJson() {
        return unansweredItemsJson;
    }

    public String getStorageRef() {
        return storageRef;
    }

    public ExecutionMode getExecutionMode() {
        return executionMode;
    }

    public boolean isMockResult() {
        return isMockResult;
    }

    public String getAgentContractVersion() {
        return agentContractVersion;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public String getToolTracesJson() {
        return toolTracesJson;
    }

    public String getIntentTraceJson() {
        return intentTraceJson;
    }
}
