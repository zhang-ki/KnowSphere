package com.knowsphere.shared;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.regex.Pattern;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestCorrelationFilter extends OncePerRequestFilter {

    private static final Pattern SAFE_ID_PATTERN = Pattern.compile("^[A-Za-z0-9_.-]{1,64}$");

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String requestId = sanitizeOrGenerate(
                request.getHeader(RequestCorrelation.REQUEST_ID_HEADER),
                RequestCorrelation::generateRequestId
        );
        String traceId = sanitizeOrGenerate(
                request.getHeader(RequestCorrelation.TRACE_ID_HEADER),
                RequestCorrelation::generateTraceId
        );

        request.setAttribute(RequestCorrelation.REQUEST_ID_ATTRIBUTE, requestId);
        request.setAttribute(RequestCorrelation.TRACE_ID_ATTRIBUTE, traceId);
        response.setHeader(RequestCorrelation.REQUEST_ID_HEADER, requestId);
        response.setHeader(RequestCorrelation.TRACE_ID_HEADER, traceId);

        RequestCorrelation.set(requestId, traceId);
        MDC.put("requestId", requestId);
        MDC.put("traceId", traceId);
        try {
            filterChain.doFilter(request, response);
        } finally {
            MDC.remove("requestId");
            MDC.remove("traceId");
            RequestCorrelation.clear();
        }
    }

    private String sanitizeOrGenerate(String raw, java.util.function.Supplier<String> generator) {
        if (raw == null) {
            return generator.get();
        }
        String trimmed = raw.trim();
        if (SAFE_ID_PATTERN.matcher(trimmed).matches()) {
            return trimmed;
        }
        return generator.get();
    }
}
