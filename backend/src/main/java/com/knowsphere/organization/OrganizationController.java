package com.knowsphere.organization;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import com.knowsphere.shared.PageResponse;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/organizations")
public class OrganizationController {

    private final OrganizationService organizationService;
    private final CurrentActorService currentActorService;

    public OrganizationController(
            OrganizationService organizationService,
            CurrentActorService currentActorService
    ) {
        this.organizationService = organizationService;
        this.currentActorService = currentActorService;
    }

    @GetMapping
    public PageResponse<OrganizationResponse> listOrganizations(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return organizationService.listOrganizations(actor, page, pageSize);
    }

    @PostMapping
    public ResponseEntity<OrganizationResponse> createOrganization(
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody CreateOrganizationRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return organizationService.createOrganization(actor, request, idempotencyKey);
    }

    @GetMapping("/{organizationId}")
    public OrganizationResponse getOrganization(
            @PathVariable("organizationId") UUID organizationId
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return organizationService.getOrganization(actor, organizationId);
    }
}
