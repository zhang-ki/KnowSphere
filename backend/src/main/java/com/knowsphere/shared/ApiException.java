package com.knowsphere.shared;

import java.util.List;

public class ApiException extends RuntimeException {

    private final ErrorCode errorCode;
    private final List<ErrorDetail> details;

    public ApiException(ErrorCode errorCode, String message, List<ErrorDetail> details) {
        super(message);
        this.errorCode = errorCode;
        this.details = details == null ? List.of() : List.copyOf(details);
    }

    public ApiException(ErrorCode errorCode, String message) {
        this(errorCode, message, List.of());
    }

    public ErrorCode errorCode() {
        return errorCode;
    }

    public List<ErrorDetail> details() {
        return details;
    }

    public static ApiException invalidArgument(String message) {
        return new ApiException(ErrorCode.INVALID_ARGUMENT, message);
    }

    public static ApiException invalidArgument(String message, List<ErrorDetail> details) {
        return new ApiException(ErrorCode.INVALID_ARGUMENT, message, details);
    }

    public static ApiException unauthenticated(String message) {
        return new ApiException(ErrorCode.UNAUTHENTICATED, message);
    }

    public static ApiException forbidden(String message) {
        return new ApiException(ErrorCode.FORBIDDEN, message);
    }

    public static ApiException forbidden(String message, List<ErrorDetail> details) {
        return new ApiException(ErrorCode.FORBIDDEN, message, details);
    }

    public static ApiException notFound(String message) {
        return new ApiException(ErrorCode.NOT_FOUND, message);
    }

    public static ApiException conflict(String message) {
        return new ApiException(ErrorCode.CONFLICT, message);
    }

    public static ApiException conflict(String message, List<ErrorDetail> details) {
        return new ApiException(ErrorCode.CONFLICT, message, details);
    }

    public static ApiException idempotencyConflict() {
        return new ApiException(
                ErrorCode.CONFLICT,
                "Idempotency-Key 已被用于不同请求内容的请求提交",
                List.of(new ErrorDetail(
                        "Idempotency-Key",
                        "DIGEST_MISMATCH",
                        "IDEMPOTENCY_PAYLOAD_CONFLICT",
                        "请使用新的 Idempotency-Key 提交变更后的请求体"
                ))
        );
    }

    public static ApiException invalidState(String message) {
        return new ApiException(ErrorCode.INVALID_STATE, message);
    }

    public static ApiException invalidState(String message, List<ErrorDetail> details) {
        return new ApiException(ErrorCode.INVALID_STATE, message, details);
    }
}
