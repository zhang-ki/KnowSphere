package com.knowsphere.identity;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import java.util.Optional;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.web.filter.OncePerRequestFilter;

public class PortAuthenticationFilter extends OncePerRequestFilter {

    private final List<ExternalAuthenticator> authenticators;
    private final AuthenticationEntryPoint authenticationEntryPoint;

    public PortAuthenticationFilter(
            List<ExternalAuthenticator> authenticators,
            AuthenticationEntryPoint authenticationEntryPoint
    ) {
        this.authenticators = authenticators == null ? List.of() : List.copyOf(authenticators);
        this.authenticationEntryPoint = authenticationEntryPoint;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (SecurityContextHolder.getContext().getAuthentication() == null) {
            try {
                for (ExternalAuthenticator authenticator : authenticators) {
                    Optional<ActorPrincipal> resolved = authenticator.authenticate(request);
                    if (resolved.isPresent()) {
                        ActorPrincipal principal = resolved.get();
                        UsernamePasswordAuthenticationToken authentication =
                                new UsernamePasswordAuthenticationToken(
                                        principal,
                                        null,
                                        List.of(new SimpleGrantedAuthority("ROLE_USER"))
                                );
                        SecurityContextHolder.getContext().setAuthentication(authentication);
                        break;
                    }
                }
            } catch (AuthenticationException ex) {
                SecurityContextHolder.clearContext();
                authenticationEntryPoint.commence(request, response, ex);
                return;
            }
        }
        filterChain.doFilter(request, response);
    }
}
