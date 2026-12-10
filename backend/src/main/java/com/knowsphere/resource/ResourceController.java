package com.knowsphere.resource;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import com.knowsphere.shared.PageResponse;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1")
public class ResourceController {

    private final ResourceService resourceService;
    private final CurrentActorService currentActorService;

    public ResourceController(
            ResourceService resourceService,
            CurrentActorService currentActorService
    ) {
        this.resourceService = resourceService;
        this.currentActorService = currentActorService;
    }

    @GetMapping("/knowledge-bases/{knowledgeBaseId}/resources")
    public PageResponse<ResourceResponse> listResources(
            @PathVariable("knowledgeBaseId") UUID knowledgeBaseId,
            @RequestParam(name = "type", required = false) ResourceType type,
            @RequestParam(name = "status", required = false) ResourceStatus status,
            @RequestParam(name = "includeArchived", required = false) Boolean includeArchived,
            @RequestParam(name = "q", required = false) String q,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return resourceService.listResources(actor, knowledgeBaseId, type, status, includeArchived, q, page, pageSize);
    }

    @PostMapping("/knowledge-bases/{knowledgeBaseId}/resources")
    public ResponseEntity<ResourceResponse> registerResource(
            @PathVariable("knowledgeBaseId") UUID knowledgeBaseId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody RegisterResourceRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return resourceService.registerResource(actor, knowledgeBaseId, request, idempotencyKey);
    }

    @PostMapping("/knowledge-bases/{knowledgeBaseId}/resources/web-import")
    public ResponseEntity<ResourceResponse> importWebPage(
            @PathVariable("knowledgeBaseId") UUID knowledgeBaseId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody WebPageImportRequest request
    ) {
        return resourceService.importWebPage(
                currentActorService.requireCurrentActor(), knowledgeBaseId, request, idempotencyKey);
    }

    @PostMapping(
            value = "/knowledge-bases/{knowledgeBaseId}/resources/upload",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    public ResponseEntity<ResourceResponse> uploadFileResource(
            @PathVariable("knowledgeBaseId") UUID knowledgeBaseId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestPart("file") MultipartFile file,
            @RequestParam(name = "resourceId", required = false) UUID resourceId,
            @RequestParam(name = "displayName", required = false) String displayName,
            @RequestParam(name = "sourceRevision", required = false) String sourceRevision
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return resourceService.uploadFileResource(
                actor,
                knowledgeBaseId,
                file,
                resourceId,
                displayName,
                sourceRevision,
                idempotencyKey
        );
    }

    @GetMapping("/resources/{resourceId}")
    public ResourceResponse getResource(@PathVariable("resourceId") UUID resourceId) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return resourceService.getResource(actor, resourceId);
    }

    @PatchMapping("/resources/{resourceId}")
    public ResourceResponse updateResource(
            @PathVariable("resourceId") UUID resourceId,
            @Valid @RequestBody UpdateResourceRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return resourceService.updateResource(actor, resourceId, request);
    }

    @DeleteMapping("/resources/{resourceId}")
    public ResourceResponse deleteResource(@PathVariable("resourceId") UUID resourceId) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return resourceService.deleteResource(actor, resourceId);
    }

    @GetMapping("/resources/{resourceId}/versions")
    public PageResponse<ResourceVersionResponse> listResourceVersions(
            @PathVariable("resourceId") UUID resourceId,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return resourceService.listResourceVersions(actor, resourceId, page, pageSize);
    }
}
