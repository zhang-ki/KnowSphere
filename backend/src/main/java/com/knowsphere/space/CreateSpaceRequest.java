package com.knowsphere.space;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record CreateSpaceRequest(
        @NotBlank(message = "空间名称不能为空")
        @Size(min = 1, max = 120, message = "空间名称长度必须在 1 到 120 个字符之间")
        String name,

        @NotNull(message = "空间类型不能为空")
        SpaceType type,

        UUID organizationId
) {
}
