package com.knowsphere.session;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import com.knowsphere.shared.PageResponse;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class SessionController {

    private final CurrentActorService currentActorService;
    private final SessionService sessionService;

    public SessionController(
            CurrentActorService currentActorService,
            SessionService sessionService
    ) {
        this.currentActorService = currentActorService;
        this.sessionService = sessionService;
    }

    @GetMapping("/sessions")
    public PageResponse<SessionResponse> listSessions(
            @RequestParam(name = "spaceId", required = false) UUID spaceId,
            @RequestParam(name = "status", required = false) SessionStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return sessionService.listSessions(actor, spaceId, status, page, pageSize);
    }

    @PostMapping("/sessions")
    public ResponseEntity<SessionResponse> createSession(
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody CreateSessionRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return sessionService.createSession(actor, request, idempotencyKey);
    }

    @GetMapping("/spaces/{spaceId}/sessions")
    public PageResponse<SessionResponse> listSpaceSessions(
            @PathVariable("spaceId") UUID spaceId,
            @RequestParam(name = "status", required = false) SessionStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return sessionService.listSessions(actor, spaceId, status, page, pageSize);
    }

    @PostMapping("/spaces/{spaceId}/sessions")
    public ResponseEntity<SessionResponse> createSpaceSession(
            @PathVariable("spaceId") UUID spaceId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody CreateSessionRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return sessionService.createSessionForSpace(actor, spaceId, request, idempotencyKey);
    }

    @GetMapping("/sessions/{sessionId}")
    public SessionResponse getSession(@PathVariable("sessionId") UUID sessionId) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return sessionService.getSession(actor, sessionId);
    }

    @PatchMapping("/sessions/{sessionId}")
    public SessionResponse updateSession(
            @PathVariable("sessionId") UUID sessionId,
            @RequestBody UpdateSessionRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return sessionService.updateSession(actor, sessionId, request);
    }
}
