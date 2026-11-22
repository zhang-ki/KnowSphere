package com.knowsphere.shared;

import java.util.List;

public record ErrorPayload(
        ErrorCode code,
        String message,
        String requestId,
        List<ErrorDetail> details
) {
}
