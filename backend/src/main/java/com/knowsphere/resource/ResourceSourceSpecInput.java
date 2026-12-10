package com.knowsphere.resource;

import jakarta.validation.constraints.Size;

public record ResourceSourceSpecInput(
        String url,
        String repositoryUrl,
        @Size(max = 128, message = "分支名称长度不能超过 128 个字符")
        String branch,
        @Size(max = 128, message = "修订提示长度不能超过 128 个字符")
        String revisionHint,
        @Size(max = 32, message = "引用类型长度不能超过 32 个字符")
        String refKind,
        @Size(max = 256, message = "引用名称长度不能超过 256 个字符")
        String refName,
        Boolean isPrivate
) {
    public ResourceSourceSpecInput(String url, String repositoryUrl, String branch, String revisionHint) {
        this(url, repositoryUrl, branch, revisionHint, null, null, null);
    }
}
