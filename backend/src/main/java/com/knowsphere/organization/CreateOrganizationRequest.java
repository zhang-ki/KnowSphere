package com.knowsphere.organization;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record CreateOrganizationRequest(
        @NotBlank(message = "组织名称不能为空")
        @Size(min = 1, max = 120, message = "组织名称长度必须在 1 到 120 个字符之间")
        String name,

        @NotBlank(message = "组织 slug 不能为空")
        @Size(min = 2, max = 64, message = "组织 slug 长度必须在 2 到 64 个字符之间")
        @Pattern(regexp = "^[a-z0-9]+(?:-[a-z0-9]+)*$", message = "组织 slug 只能包含小写字母、数字和连字符")
        String slug
) {
}
