package com.knowsphere.resource;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record RegisterResourceRequest(
        @NotNull(message = "资源类型不能为空")
        RegisterableResourceType type,

        @NotBlank(message = "资源名称不能为空")
        @Size(min = 1, max = 200, message = "资源名称长度必须在 1 到 200 个字符之间")
        String displayName,

        @NotNull(message = "资源来源元数据不能为空")
        @Valid
        ResourceSourceSpecInput source
) {
}
