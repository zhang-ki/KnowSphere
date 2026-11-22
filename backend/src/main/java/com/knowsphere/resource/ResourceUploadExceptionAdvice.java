package com.knowsphere.resource;

import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.shared.ErrorResponse;
import com.knowsphere.shared.RequestCorrelation;
import java.util.List;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ResourceUploadExceptionAdvice {

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ErrorResponse> handleMaxUploadSizeExceeded(MaxUploadSizeExceededException ex) {
        return buildPayloadTooLarge();
    }

    @ExceptionHandler(MissingServletRequestPartException.class)
    public ResponseEntity<ErrorResponse> handleMissingPart(MissingServletRequestPartException ex) {
        String partName = ex.getRequestPartName();
        return build(
                ErrorCode.INVALID_ARGUMENT,
                "缺少必需的上传文件字段: " + partName,
                List.of(new ErrorDetail(partName, "MISSING_PART", "REQUIRED_MULTIPART_PART_MISSING", "请提供必需的 multipart 字段"))
        );
    }

    @ExceptionHandler(MultipartException.class)
    public ResponseEntity<ErrorResponse> handleMultipartException(MultipartException ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            if (cursor instanceof MaxUploadSizeExceededException
                    || cursor.getClass().getSimpleName().contains("SizeLimitExceeded")
                    || cursor.getClass().getSimpleName().contains("FileSizeLimitExceeded")) {
                return buildPayloadTooLarge();
            }
            cursor = cursor.getCause();
        }
        return build(
                ErrorCode.INVALID_ARGUMENT,
                "multipart 请求格式不合法或文件内容缺失",
                List.of(new ErrorDetail("file", "MALFORMED_MULTIPART", "INVALID_MULTIPART_REQUEST", "请使用有效的 multipart/form-data 上传请求"))
        );
    }

    private ResponseEntity<ErrorResponse> buildPayloadTooLarge() {
        return build(
                ErrorCode.PAYLOAD_TOO_LARGE,
                "上传文件超出平台限制（最大 100 MiB）",
                List.of(new ErrorDetail("file", "SIZE_LIMIT_EXCEEDED", "MAX_100_MIB", "请拆分文件或压缩后重新上传"))
        );
    }

    private ResponseEntity<ErrorResponse> build(ErrorCode code, String message, List<ErrorDetail> details) {
        String requestId = RequestCorrelation.currentRequestId();
        return ResponseEntity.status(code.httpStatus())
                .body(ErrorResponse.of(code, message, requestId, details));
    }
}
