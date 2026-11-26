package com.knowsphere.auth;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.ExternalAuthenticator;
import com.knowsphere.identity.UserEntity;
import com.knowsphere.identity.UserRepository;
import com.knowsphere.identity.UserStatus;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.Optional;
import org.springframework.stereotype.Component;

@Component
public class SessionCookieAuthenticator implements ExternalAuthenticator {

    private final AuthProperties authProperties;
    private final AuthSessionRepository authSessionRepository;
    private final UserRepository userRepository;

    public SessionCookieAuthenticator(
            AuthProperties authProperties,
            AuthSessionRepository authSessionRepository,
            UserRepository userRepository
    ) {
        this.authProperties = authProperties;
        this.authSessionRepository = authSessionRepository;
        this.userRepository = userRepository;
    }

    @Override
    public Optional<ActorPrincipal> authenticate(HttpServletRequest request) {
        String rawToken = extractToken(request);
        if (rawToken == null || rawToken.isBlank()) {
            return Optional.empty();
        }
        String tokenHash = AuthCrypto.sha256Hex(rawToken);
        Optional<AuthSessionEntity> sessionOpt = authSessionRepository.findByTokenHash(tokenHash);
        if (sessionOpt.isEmpty()) {
            return Optional.empty();
        }
        AuthSessionEntity session = sessionOpt.get();
        Instant now = Instant.now();
        if (session.getRevokedAt() != null || !session.getExpiresAt().isAfter(now)) {
            return Optional.empty();
        }
        Optional<UserEntity> userOpt = userRepository.findById(session.getUserId());
        if (userOpt.isEmpty() || userOpt.get().getStatus() != UserStatus.ACTIVE) {
            return Optional.empty();
        }
        return Optional.of(ActorPrincipal.from(userOpt.get()));
    }

    String extractToken(HttpServletRequest request) {
        String authHeader = request.getHeader("Authorization");
        if (authHeader != null && authHeader.regionMatches(true, 0, "Bearer ", 0, 7)) {
            String candidate = authHeader.substring(7).trim();
            if (candidate.startsWith(AuthCrypto.SESSION_TOKEN_PREFIX)) {
                return candidate;
            }
        }
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            String cookieName = authProperties.getCookieName();
            for (Cookie cookie : cookies) {
                if (cookieName.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                    return cookie.getValue().trim();
                }
            }
        }
        return null;
    }
}
