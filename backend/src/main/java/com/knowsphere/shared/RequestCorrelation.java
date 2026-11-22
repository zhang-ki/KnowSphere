package com.knowsphere.shared;

import java.util.UUID;

public final class RequestCorrelation {

    public static final String REQUEST_ID_HEADER = "X-Request-Id";
    public static final String TRACE_ID_HEADER = "X-Trace-Id";
    public static final String REQUEST_ID_ATTRIBUTE = RequestCorrelation.class.getName() + ".REQUEST_ID";
    public static final String TRACE_ID_ATTRIBUTE = RequestCorrelation.class.getName() + ".TRACE_ID";

    private static final ThreadLocal<Context> CURRENT = new ThreadLocal<>();

    private RequestCorrelation() {
    }

    public static void set(String requestId, String traceId) {
        CURRENT.set(new Context(requestId, traceId));
    }

    public static void clear() {
        CURRENT.remove();
    }

    public static String currentRequestId() {
        Context ctx = CURRENT.get();
        return ctx != null ? ctx.requestId() : generateRequestId();
    }

    public static String currentTraceId() {
        Context ctx = CURRENT.get();
        return ctx != null ? ctx.traceId() : generateTraceId();
    }

    public static String generateRequestId() {
        return "req_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
    }

    public static String generateTraceId() {
        return "trc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
    }

    public record Context(String requestId, String traceId) {
    }
}
