package com.knowsphere.shared;

import java.util.List;

public record ErrorResponse(ErrorPayload error) {

    public static ErrorResponse of(ErrorCode code, String message, String requestId, List<ErrorDetail> details) {
        return new ErrorResponse(new ErrorPayload(
                code,
                message,
                requestId,
                details == null ? List.of() : List.copyOf(details)
        ));
    }
}
