package com.knowsphere.identity;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Profile({"local", "test"})
public class DevActorAuthenticationFilter extends OncePerRequestFilter {

    public static final String HEADER_SUBJECT = "X-Dev-User-Subject";
    public static final String HEADER_NAME = "X-Dev-User-Name";
    public static final String HEADER_EMAIL = "X-Dev-User-Email";

    private static final int MAX_SUBJECT_LENGTH = 255;

    private final IdentityProvisioningService identityProvisioningService;
    private final AuthenticationEntryPoint authenticationEntryPoint;

    public DevActorAuthenticationFilter(
            IdentityProvisioningService identityProvisioningService,
            AuthenticationEntryPoint authenticationEntryPoint
    ) {
        this.identityProvisioningService = identityProvisioningService;
        this.authenticationEntryPoint = authenticationEntryPoint;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (SecurityContextHolder.getContext().getAuthentication() == null) {
            String rawSubject = request.getHeader(HEADER_SUBJECT);
            if (rawSubject == null) {
                String authHeader = request.getHeader("Authorization");
                if (authHeader != null && authHeader.regionMatches(true, 0, "Bearer ", 0, 7)) {
                    String bearer = authHeader.substring(7).trim();
                    if (bearer.startsWith("oidc|") || bearer.startsWith("dev:")) {
                        rawSubject = bearer;
                    }
                }
            }
            if (rawSubject != null) {
                String subject = rawSubject.trim();
                if (subject.isEmpty() || subject.length() > MAX_SUBJECT_LENGTH) {
                    SecurityContextHolder.clearContext();
                    authenticationEntryPoint.commence(
                            request,
                            response,
                            new BadCredentialsException("Invalid dev user subject header")
                    );
                    return;
                }
                try {
                    String displayName = request.getHeader(HEADER_NAME);
                    String email = request.getHeader(HEADER_EMAIL);
                    ActorPrincipal principal = identityProvisioningService.resolveOrProvisionActiveUser(
                            subject,
                            displayName,
                            email
                    );
                    UsernamePasswordAuthenticationToken authentication =
                            new UsernamePasswordAuthenticationToken(
                                    principal,
                                    null,
                                    List.of(new SimpleGrantedAuthority("ROLE_USER"))
                            );
                    SecurityContextHolder.getContext().setAuthentication(authentication);
                } catch (AuthenticationException ex) {
                    SecurityContextHolder.clearContext();
                    authenticationEntryPoint.commence(request, response, ex);
                    return;
                }
            }
        }
        filterChain.doFilter(request, response);
    }
}
