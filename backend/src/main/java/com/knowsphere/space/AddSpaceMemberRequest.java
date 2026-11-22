package com.knowsphere.space;

import jakarta.validation.constraints.NotNull;
import java.util.UUID;

public record AddSpaceMemberRequest(
        @NotNull(message = "userId 不能为空")
        UUID userId,

        @NotNull(message = "role 不能为空")
        SpaceRole role
) {
}
