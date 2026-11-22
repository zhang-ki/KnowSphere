package com.knowsphere.identity;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Optional;
import org.springframework.security.core.AuthenticationException;

/**
 * Production identity provider adapter port (OIDC bearer token or secure session cookie).
 * Implementations will be bound once the production IdP strategy is frozen.
 */
public interface ExternalAuthenticator {

    Optional<ActorPrincipal> authenticate(HttpServletRequest request) throws AuthenticationException;
}
