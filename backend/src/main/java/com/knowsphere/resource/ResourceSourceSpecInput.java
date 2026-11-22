package com.knowsphere.resource;

import jakarta.validation.constraints.Size;

public record ResourceSourceSpecInput(
        String url,
        String repositoryUrl,
        @Size(max = 128, message = "分支名称长度不能超过 128 个字符")
        String branch,
        @Size(max = 128, message = "修订提示长度不能超过 128 个字符")
        String revisionHint
) {
}
