package com.knowsphere.resource;

import jakarta.validation.constraints.Size;

public record UpdateResourceRequest(
        @Size(min = 1, max = 200, message = "资源名称长度必须在 1 到 200 个字符之间")
        String displayName,
        ResourcePatchStatus status
) {
}
