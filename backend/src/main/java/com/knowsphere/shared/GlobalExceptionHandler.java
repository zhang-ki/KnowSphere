package com.knowsphere.shared;

import com.fasterxml.jackson.databind.exc.InvalidFormatException;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import com.fasterxml.jackson.databind.exc.UnrecognizedPropertyException;
import jakarta.validation.ConstraintViolationException;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ErrorResponse> handleApiException(ApiException ex) {
        return build(ex.errorCode(), ex.getMessage(), ex.details());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleMethodArgumentNotValid(MethodArgumentNotValidException ex) {
        List<ErrorDetail> details = ex.getBindingResult().getFieldErrors().stream()
                .map(this::toErrorDetail)
                .toList();
        return build(ErrorCode.INVALID_ARGUMENT, "请求参数校验失败", details);
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ErrorResponse> handleConstraintViolation(ConstraintViolationException ex) {
        List<ErrorDetail> details = ex.getConstraintViolations().stream()
                .map(v -> new ErrorDetail(
                        v.getPropertyPath().toString(),
                        "CONSTRAINT_VIOLATION",
                        "INVALID_VALUE",
                        v.getMessage()
                ))
                .toList();
        return build(ErrorCode.INVALID_ARGUMENT, "请求参数约束校验失败", details);
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ErrorResponse> handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
        String field = ex.getName();
        return build(
                ErrorCode.INVALID_ARGUMENT,
                "请求参数格式不合法: " + field,
                List.of(new ErrorDetail(field, "INVALID_FORMAT", "TYPE_MISMATCH", "参数格式不符合要求"))
        );
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorResponse> handleNotReadable(HttpMessageNotReadableException ex) {
        Throwable cause = ex.getCause();
        if (cause instanceof UnrecognizedPropertyException unrecognized) {
            String field = unrecognized.getPropertyName();
            return build(
                    ErrorCode.INVALID_ARGUMENT,
                    "请求包含未定义的字段: " + field,
                    List.of(new ErrorDetail(field, "UNKNOWN_FIELD", "ADDITIONAL_PROPERTIES_FORBIDDEN", "不允许传入未声明字段"))
            );
        }
        if (cause instanceof InvalidFormatException invalidFormat) {
            String field = extractFieldPath(invalidFormat.getPath());
            return build(
                    ErrorCode.INVALID_ARGUMENT,
                    "请求字段格式或枚举值不合法",
                    List.of(new ErrorDetail(field, "INVALID_FORMAT", "VALUE_NOT_ACCEPTED", "字段格式或枚举值无效"))
            );
        }
        if (cause instanceof MismatchedInputException mismatched) {
            String field = extractFieldPath(mismatched.getPath());
            return build(
                    ErrorCode.INVALID_ARGUMENT,
                    "请求体结构不合法",
                    List.of(new ErrorDetail(field, "INVALID_JSON_STRUCTURE", "MALFORMED_FIELD", "请检查请求体字段类型"))
            );
        }
        return build(
                ErrorCode.INVALID_ARGUMENT,
                "请求体 JSON 无法解析或缺失",
                List.of(new ErrorDetail(null, "MALFORMED_JSON", "BODY_UNREADABLE", "请提供有效的 UTF-8 JSON 请求体"))
        );
    }

    @ExceptionHandler({MissingServletRequestParameterException.class, MissingRequestHeaderException.class})
    public ResponseEntity<ErrorResponse> handleMissingParam(Exception ex) {
        return build(
                ErrorCode.INVALID_ARGUMENT,
                "缺少必需的请求参数或请求头",
                List.of(new ErrorDetail(null, "MISSING_PARAMETER", "REQUIRED_PARAMETER_MISSING", "请检查必需参数"))
        );
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public ResponseEntity<ErrorResponse> handleUnsupportedMediaType(HttpMediaTypeNotSupportedException ex) {
        return build(
                ErrorCode.UNSUPPORTED_MEDIA_TYPE,
                "不支持的请求 Content-Type",
                List.of(new ErrorDetail("Content-Type", "UNSUPPORTED_MEDIA_TYPE", "JSON_REQUIRED", "请使用 application/json"))
        );
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ErrorResponse> handleMethodNotSupported(HttpRequestMethodNotSupportedException ex) {
        return build(
                ErrorCode.INVALID_ARGUMENT,
                "当前路径不支持 HTTP 方法: " + ex.getMethod(),
                List.of()
        );
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ErrorResponse> handleNotFound(NoResourceFoundException ex) {
        return build(ErrorCode.NOT_FOUND, "请求的接口或资源不存在", List.of());
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ErrorResponse> handleAuthenticationException(AuthenticationException ex) {
        return build(ErrorCode.UNAUTHENTICATED, "认证身份缺失或无效，请重新登录", List.of());
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleAccessDeniedException(AccessDeniedException ex) {
        return build(ErrorCode.FORBIDDEN, "当前用户无权执行此操作", List.of());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleUnexpected(Exception ex) {
        String requestId = RequestCorrelation.currentRequestId();
        log.error("Unhandled exception for requestId={}", requestId, ex);
        return build(
                ErrorCode.INTERNAL_ERROR,
                "平台处理请求时发生内部错误，请联系运维并提供 requestId",
                List.of()
        );
    }

    private ErrorDetail toErrorDetail(FieldError fieldError) {
        return new ErrorDetail(
                fieldError.getField(),
                "VALIDATION_FAILED",
                fieldError.getCode(),
                fieldError.getDefaultMessage() == null ? "字段校验失败" : fieldError.getDefaultMessage()
        );
    }

    private String extractFieldPath(List<com.fasterxml.jackson.databind.JsonMappingException.Reference> path) {
        if (path == null || path.isEmpty()) {
            return null;
        }
        return path.stream()
                .map(ref -> ref.getFieldName() != null ? ref.getFieldName() : "[" + ref.getIndex() + "]")
                .reduce((a, b) -> a + "." + b)
                .orElse(null);
    }

    private ResponseEntity<ErrorResponse> build(ErrorCode code, String message, List<ErrorDetail> details) {
        String requestId = RequestCorrelation.currentRequestId();
        return ResponseEntity.status(code.httpStatus())
                .body(ErrorResponse.of(code, message, requestId, details));
    }
}
