package com.knowsphere.auth;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AuthController {

    private final AuthService authService;
    private final AuthProperties authProperties;
    private final SessionCookieAuthenticator sessionCookieAuthenticator;
    private final CurrentActorService currentActorService;

    public AuthController(
            AuthService authService,
            AuthProperties authProperties,
            SessionCookieAuthenticator sessionCookieAuthenticator,
            CurrentActorService currentActorService
    ) {
        this.authService = authService;
        this.authProperties = authProperties;
        this.sessionCookieAuthenticator = sessionCookieAuthenticator;
        this.currentActorService = currentActorService;
    }

    @PostMapping("/api/v1/auth/send-code")
    public ResponseEntity<AuthDtos.SendCodeResponse> sendCode(@RequestBody AuthDtos.SendCodeRequest request) {
        return ResponseEntity.ok(authService.sendVerificationCode(request));
    }

    @PostMapping("/api/v1/auth/register")
    public ResponseEntity<AuthDtos.AuthResponse> register(
            @RequestBody AuthDtos.RegisterRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        AuthDtos.AuthResult result = authService.register(request, httpRequest.getHeader("User-Agent"));
        attachSessionCookie(httpResponse, result.rawSessionToken(), result.expiresAt());
        return ResponseEntity.status(HttpStatus.CREATED).body(new AuthDtos.AuthResponse(
                result.actor(),
                result.expiresAt(),
                result.acceptedInvitations()
        ));
    }

    @PostMapping("/api/v1/auth/login")
    public ResponseEntity<AuthDtos.AuthResponse> loginWithPassword(
            @RequestBody AuthDtos.LoginPasswordRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        AuthDtos.AuthResult result = authService.loginWithPassword(request, httpRequest.getHeader("User-Agent"));
        attachSessionCookie(httpResponse, result.rawSessionToken(), result.expiresAt());
        return ResponseEntity.ok(new AuthDtos.AuthResponse(
                result.actor(),
                result.expiresAt(),
                result.acceptedInvitations()
        ));
    }

    @PostMapping("/api/v1/auth/login-code")
    public ResponseEntity<AuthDtos.AuthResponse> loginWithCode(
            @RequestBody AuthDtos.LoginCodeRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        AuthDtos.AuthResult result = authService.loginWithCode(request, httpRequest.getHeader("User-Agent"));
        attachSessionCookie(httpResponse, result.rawSessionToken(), result.expiresAt());
        return ResponseEntity.ok(new AuthDtos.AuthResponse(
                result.actor(),
                result.expiresAt(),
                result.acceptedInvitations()
        ));
    }

    @PostMapping("/api/v1/auth/logout")
    public ResponseEntity<Map<String, Object>> logout(
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        String token = sessionCookieAuthenticator.extractToken(httpRequest);
        authService.logout(token);
        clearSessionCookie(httpResponse);
        return ResponseEntity.ok(Map.of("loggedOut", true));
    }

    @PostMapping("/api/v1/organizations/{organizationId}/invitations")
    public ResponseEntity<AuthDtos.OrgInvitationResponse> createOrganizationInvitation(
            @PathVariable UUID organizationId,
            @RequestBody AuthDtos.CreateOrgInvitationRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        AuthDtos.OrgInvitationResponse response = authService.inviteToOrganization(actor, organizationId, request);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @GetMapping("/api/v1/organizations/{organizationId}/invitations")
    public ResponseEntity<List<AuthDtos.OrgInvitationResponse>> listOrganizationInvitations(
            @PathVariable UUID organizationId
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return ResponseEntity.ok(authService.listOrganizationInvitations(actor, organizationId));
    }

    private void attachSessionCookie(HttpServletResponse response, String rawToken, Instant expiresAt) {
        long maxAge = Math.max(60L, Duration.between(Instant.now(), expiresAt).getSeconds());
        ResponseCookie cookie = ResponseCookie.from(authProperties.getCookieName(), rawToken)
                .httpOnly(true)
                .secure(authProperties.isCookieSecure())
                .sameSite("Lax")
                .path("/")
                .maxAge(maxAge)
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private void clearSessionCookie(HttpServletResponse response) {
        ResponseCookie cookie = ResponseCookie.from(authProperties.getCookieName(), "")
                .httpOnly(true)
                .secure(authProperties.isCookieSecure())
                .sameSite("Lax")
                .path("/")
                .maxAge(0)
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }
}
