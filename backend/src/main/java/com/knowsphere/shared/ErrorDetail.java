package com.knowsphere.shared;

public record ErrorDetail(
        String field,
        String reason,
        String code,
        String message
) {
}
