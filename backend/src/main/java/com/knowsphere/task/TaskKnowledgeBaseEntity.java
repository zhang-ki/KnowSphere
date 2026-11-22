package com.knowsphere.task;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "task_knowledge_bases")
public class TaskKnowledgeBaseEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "task_id", nullable = false, updatable = false)
    private UUID taskId;

    @Column(name = "knowledge_base_id", nullable = false, updatable = false)
    private UUID knowledgeBaseId;

    @Column(name = "space_id", nullable = false, updatable = false)
    private UUID spaceId;

    @Column(name = "ordinal", nullable = false, updatable = false)
    private int ordinal;

    protected TaskKnowledgeBaseEntity() {
    }

    public TaskKnowledgeBaseEntity(
            UUID id,
            UUID taskId,
            UUID knowledgeBaseId,
            UUID spaceId,
            int ordinal
    ) {
        this.id = id;
        this.taskId = taskId;
        this.knowledgeBaseId = knowledgeBaseId;
        this.spaceId = spaceId;
        this.ordinal = ordinal;
    }

    public UUID getId() {
        return id;
    }

    public UUID getTaskId() {
        return taskId;
    }

    public UUID getKnowledgeBaseId() {
        return knowledgeBaseId;
    }

    public UUID getSpaceId() {
        return spaceId;
    }

    public int getOrdinal() {
        return ordinal;
    }
}
