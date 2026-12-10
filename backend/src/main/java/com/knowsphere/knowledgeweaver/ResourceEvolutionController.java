package com.knowsphere.knowledgeweaver;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.RefreshResourceRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceCallGraphResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceContextReadRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceContextReadResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceGrepRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceGrepResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceOutlineResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceRefreshResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceVersionDiffRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceVersionDiffResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.SourceRevisionListResponse;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/resources")
public class ResourceEvolutionController {

    private final ResourceEvolutionService evolutionService;
    private final CurrentActorService currentActorService;

    public ResourceEvolutionController(
            ResourceEvolutionService evolutionService,
            CurrentActorService currentActorService
    ) {
        this.evolutionService = evolutionService;
        this.currentActorService = currentActorService;
    }

    @PostMapping("/{resourceId}/refresh")
    public ResponseEntity<ResourceRefreshResponse> refreshResource(
            @PathVariable("resourceId") UUID resourceId,
            @Valid @RequestBody(required = false) RefreshResourceRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        ResourceRefreshResponse response = evolutionService.refreshGitRepository(actor, resourceId, request);
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(response);
    }

    @GetMapping("/{resourceId}/revisions")
    public SourceRevisionListResponse listResourceRevisions(
            @PathVariable("resourceId") UUID resourceId,
            @RequestParam(name = "branch", required = false) String branch,
            @RequestParam(name = "commitPrefix", required = false) String commitPrefix,
            @RequestParam(name = "since", required = false) String since,
            @RequestParam(name = "until", required = false) String until,
            @RequestParam(name = "offset", required = false) Integer offset,
            @RequestParam(name = "limit", required = false) Integer limit
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return evolutionService.listRevisions(actor, resourceId, branch, commitPrefix, since, until, offset, limit);
    }

    @PostMapping("/{resourceId}/diff")
    public ResourceVersionDiffResponse diffResourceVersions(
            @PathVariable("resourceId") UUID resourceId,
            @Valid @RequestBody(required = false) ResourceVersionDiffRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return evolutionService.diffVersions(actor, resourceId, request);
    }

    @GetMapping("/{resourceId}/outline")
    public ResourceOutlineResponse getResourceOutline(
            @PathVariable("resourceId") UUID resourceId,
            @RequestParam(name = "path", required = false) String path,
            @RequestParam(name = "revisionId", required = false) String revisionId,
            @RequestParam(name = "maxDepth", required = false) Integer maxDepth,
            @RequestParam(name = "limit", required = false) Integer limit
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return evolutionService.getOutline(actor, resourceId, path, revisionId, maxDepth, limit);
    }

    @PostMapping("/{resourceId}/context/read")
    public ResourceContextReadResponse readResourceContext(
            @PathVariable("resourceId") UUID resourceId,
            @Valid @RequestBody ResourceContextReadRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return evolutionService.readContext(actor, resourceId, request);
    }

    @PostMapping("/{resourceId}/grep")
    public ResourceGrepResponse grepResourceText(
            @PathVariable("resourceId") UUID resourceId,
            @Valid @RequestBody ResourceGrepRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return evolutionService.grepText(actor, resourceId, request);
    }

    @GetMapping("/{resourceId}/call-graph")
    public ResourceCallGraphResponse traceResourceCallGraph(
            @PathVariable("resourceId") UUID resourceId,
            @RequestParam(name = "symbol") String symbol,
            @RequestParam(name = "revisionId", required = false) String revisionId,
            @RequestParam(name = "direction", required = false) String direction,
            @RequestParam(name = "maxDepth", required = false) Integer maxDepth
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return evolutionService.traceCallGraph(actor, resourceId, symbol, revisionId, direction, maxDepth);
    }
}
