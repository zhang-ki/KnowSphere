package com.knowsphere.identity;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.util.Locale;
import java.util.Set;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Defense-in-depth CSRF protection for cookie-authenticated state-changing requests.
 * Supplements {@code SameSite=Lax} by validating browser {@code Sec-Fetch-Site} and {@code Origin}/{@code Referer}
 * headers against the request host (or proxy-forwarded host) whenever the session cookie is present.
 */
public class CookieCsrfOriginFilter extends OncePerRequestFilter {

    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS", "TRACE");

    private final String sessionCookieName;
    private final boolean cookieSecure;
    private final AccessDeniedHandler accessDeniedHandler;

    public CookieCsrfOriginFilter(
            String sessionCookieName,
            boolean cookieSecure,
            AccessDeniedHandler accessDeniedHandler
    ) {
        this.sessionCookieName = sessionCookieName;
        this.cookieSecure = cookieSecure;
        this.accessDeniedHandler = accessDeniedHandler;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String method = request.getMethod();
        if (method == null || SAFE_METHODS.contains(method.toUpperCase(Locale.ROOT))) {
            filterChain.doFilter(request, response);
            return;
        }
        if (!hasSessionCookie(request)) {
            filterChain.doFilter(request, response);
            return;
        }

        String fetchSite = request.getHeader("Sec-Fetch-Site");
        if (fetchSite != null && "cross-site".equalsIgnoreCase(fetchSite.trim())) {
            accessDeniedHandler.handle(request, response, new AccessDeniedException("跨站请求已被 CSRF 来源策略拦截"));
            return;
        }

        String origin = request.getHeader("Origin");
        String referer = request.getHeader("Referer");
        boolean hasOrigin = origin != null && !origin.isBlank();
        boolean hasReferer = referer != null && !referer.isBlank();

        if (hasOrigin) {
            if ("null".equalsIgnoreCase(origin.trim()) || !matchesRequestHost(origin.trim(), request)) {
                accessDeniedHandler.handle(request, response, new AccessDeniedException("请求来源 Origin 与当前站点不匹配"));
                return;
            }
        } else if (hasReferer) {
            if (!matchesRequestHost(referer.trim(), request)) {
                accessDeniedHandler.handle(request, response, new AccessDeniedException("请求来源 Referer 与当前站点不匹配"));
                return;
            }
        } else if (fetchSite == null || !"same-origin".equalsIgnoreCase(fetchSite.trim())) {
            accessDeniedHandler.handle(request, response, new AccessDeniedException("缺少有效的同源来源校验头（Origin/Referer/Sec-Fetch-Site）"));
            return;
        }

        filterChain.doFilter(request, response);
    }

    private boolean hasSessionCookie(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return false;
        }
        for (Cookie cookie : cookies) {
            if (sessionCookieName.equals(cookie.getName())
                    && cookie.getValue() != null
                    && !cookie.getValue().isBlank()) {
                return true;
            }
        }
        return false;
    }

    private boolean matchesRequestHost(String urlValue, HttpServletRequest request) {
        URI uri;
        try {
            uri = URI.create(urlValue);
        } catch (IllegalArgumentException ex) {
            return false;
        }
        String originScheme = uri.getScheme();
        String originHost = uri.getHost();
        if (originScheme == null || originHost == null || originHost.isBlank()) {
            return false;
        }
        String normalizedOriginScheme = originScheme.toLowerCase(Locale.ROOT);
        if (!"http".equals(normalizedOriginScheme) && !"https".equals(normalizedOriginScheme)) {
            return false;
        }

        String requestScheme = resolveEffectiveScheme(request);
        if (!normalizedOriginScheme.equals(requestScheme)) {
            return false;
        }
        if (cookieSecure && !"https".equals(normalizedOriginScheme) && !isLoopbackHost(originHost)) {
            return false;
        }

        String originAuthority = normalizeHostPort(originHost, uri.getPort(), normalizedOriginScheme);

        String hostHeader = request.getHeader("Host");
        if (hostHeader != null && !hostHeader.isBlank()) {
            if (normalizeRawAuthority(hostHeader.trim(), requestScheme).equalsIgnoreCase(originAuthority)) {
                return true;
            }
        }

        String serverAuthority = normalizeHostPort(request.getServerName(), request.getServerPort(), requestScheme);
        return serverAuthority.equalsIgnoreCase(originAuthority);
    }

    private String resolveEffectiveScheme(HttpServletRequest request) {
        String forwardedProto = request.getHeader("X-Forwarded-Proto");
        if (forwardedProto != null && !forwardedProto.isBlank()) {
            String first = forwardedProto.split(",")[0].trim().toLowerCase(Locale.ROOT);
            if ("http".equals(first) || "https".equals(first)) {
                return first;
            }
        }
        String scheme = request.getScheme();
        return scheme == null ? "http" : scheme.toLowerCase(Locale.ROOT);
    }

    private boolean isLoopbackHost(String host) {
        String lower = host.toLowerCase(Locale.ROOT);
        return "localhost".equals(lower) || "127.0.0.1".equals(lower) || "::1".equals(lower) || "[::1]".equals(lower);
    }

    private String normalizeRawAuthority(String hostHeader, String scheme) {
        try {
            String s = (scheme == null || scheme.isBlank()) ? "http" : scheme.trim().toLowerCase(Locale.ROOT);
            URI parsed = URI.create(s + "://" + hostHeader);
            if (parsed.getHost() != null) {
                return normalizeHostPort(parsed.getHost(), parsed.getPort(), s);
            }
        } catch (IllegalArgumentException ignored) {
            // fallback
        }
        return hostHeader.toLowerCase(Locale.ROOT);
    }

    private String normalizeHostPort(String host, int port, String scheme) {
        String lowerHost = host.toLowerCase(Locale.ROOT);
        String s = scheme == null ? "" : scheme.toLowerCase(Locale.ROOT);
        if (port <= 0 || ("http".equals(s) && port == 80) || ("https".equals(s) && port == 443)) {
            return lowerHost;
        }
        return lowerHost + ":" + port;
    }
}
