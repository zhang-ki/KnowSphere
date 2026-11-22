package com.knowsphere.identity;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.ErrorResponse;
import com.knowsphere.shared.RequestCorrelation;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.stereotype.Component;

@Component
public class ApiAuthenticationEntryPoint implements AuthenticationEntryPoint {

    private final ObjectMapper objectMapper;

    public ApiAuthenticationEntryPoint(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public void commence(
            HttpServletRequest request,
            HttpServletResponse response,
            AuthenticationException authException
    ) throws IOException {
        ErrorResponse body = ErrorResponse.of(
                ErrorCode.UNAUTHENTICATED,
                "认证身份缺失或会话已过期，请重新登录",
                RequestCorrelation.currentRequestId(),
                List.of()
        );
        response.setStatus(ErrorCode.UNAUTHENTICATED.httpStatus().value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        objectMapper.writeValue(response.getWriter(), body);
    }
}
