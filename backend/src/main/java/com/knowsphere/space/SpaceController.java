package com.knowsphere.space;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import com.knowsphere.shared.PageResponse;
import jakarta.validation.Valid;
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
public class SpaceController {

    private final SpaceService spaceService;
    private final SpaceMemberService spaceMemberService;
    private final CurrentActorService currentActorService;

    public SpaceController(
            SpaceService spaceService,
            SpaceMemberService spaceMemberService,
            CurrentActorService currentActorService
    ) {
        this.spaceService = spaceService;
        this.spaceMemberService = spaceMemberService;
        this.currentActorService = currentActorService;
    }

    @GetMapping("/organizations/{organizationId}/spaces")
    public PageResponse<SpaceResponse> listOrganizationSpaces(
            @PathVariable("organizationId") UUID organizationId,
            @RequestParam(name = "status", required = false) SpaceStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceService.listOrganizationSpaces(actor, organizationId, status, page, pageSize);
    }

    @GetMapping("/spaces")
    public PageResponse<SpaceResponse> listSpaces(
            @RequestParam(name = "type", required = false) SpaceType type,
            @RequestParam(name = "organizationId", required = false) UUID organizationId,
            @RequestParam(name = "status", required = false) SpaceStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceService.listSpaces(actor, type, organizationId, status, page, pageSize);
    }

    @PostMapping("/spaces")
    public ResponseEntity<SpaceResponse> createSpace(
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody CreateSpaceRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceService.createSpace(actor, request, idempotencyKey);
    }

    @GetMapping("/spaces/{spaceId}")
    public SpaceResponse getSpace(
            @PathVariable("spaceId") UUID spaceId
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceService.getSpace(actor, spaceId);
    }

    @PatchMapping("/spaces/{spaceId}")
    public SpaceResponse updateSpace(
            @PathVariable("spaceId") UUID spaceId,
            @Valid @RequestBody UpdateSpaceRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceService.updateSpace(actor, spaceId, request);
    }

    @GetMapping("/spaces/{spaceId}/members")
    public PageResponse<SpaceMemberResponse> listSpaceMembers(
            @PathVariable("spaceId") UUID spaceId,
            @RequestParam(name = "status", required = false) MembershipStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceMemberService.listMembers(actor, spaceId, status, page, pageSize);
    }

    @PostMapping("/spaces/{spaceId}/members")
    public ResponseEntity<SpaceMemberResponse> addSpaceMember(
            @PathVariable("spaceId") UUID spaceId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody AddSpaceMemberRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceMemberService.addMember(actor, spaceId, request, idempotencyKey);
    }

    @PatchMapping("/spaces/{spaceId}/members/{userId}")
    public SpaceMemberResponse updateSpaceMember(
            @PathVariable("spaceId") UUID spaceId,
            @PathVariable("userId") UUID userId,
            @Valid @RequestBody UpdateSpaceMemberRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceMemberService.updateMember(actor, spaceId, userId, request);
    }
}
