package com.knowsphere.knowledgebase;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonSetter;
import jakarta.validation.constraints.Size;

public class UpdateKnowledgeBaseRequest {

    @Size(min = 1, max = 120, message = "知识库名称长度必须在 1 到 120 个字符之间")
    private String name;

    @Size(max = 2000, message = "知识库描述长度不能超过 2000 个字符")
    private String description;

    private boolean descriptionProvided;

    private KnowledgeBaseStatus status;

    public UpdateKnowledgeBaseRequest() {
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getDescription() {
        return description;
    }

    @JsonSetter("description")
    public void setDescription(String description) {
        this.description = description;
        this.descriptionProvided = true;
    }

    @JsonIgnore
    public boolean isDescriptionProvided() {
        return descriptionProvided;
    }

    public KnowledgeBaseStatus getStatus() {
        return status;
    }

    public void setStatus(KnowledgeBaseStatus status) {
        this.status = status;
    }
}
