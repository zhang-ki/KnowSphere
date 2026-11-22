package com.knowsphere.knowledgebase;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateKnowledgeBaseRequest(
        @NotBlank(message = "知识库名称不能为空")
        @Size(min = 1, max = 120, message = "知识库名称长度必须在 1 到 120 个字符之间")
        String name,

        @Size(max = 2000, message = "知识库描述长度不能超过 2000 个字符")
        String description
) {
}
