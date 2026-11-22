package com.knowsphere.knowledgebase;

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
public class KnowledgeBaseController {

    private final KnowledgeBaseService knowledgeBaseService;
    private final CurrentActorService currentActorService;

    public KnowledgeBaseController(
            KnowledgeBaseService knowledgeBaseService,
            CurrentActorService currentActorService
    ) {
        this.knowledgeBaseService = knowledgeBaseService;
        this.currentActorService = currentActorService;
    }

    @GetMapping("/spaces/{spaceId}/knowledge-bases")
    public PageResponse<KnowledgeBaseResponse> listKnowledgeBases(
            @PathVariable("spaceId") UUID spaceId,
            @RequestParam(name = "status", required = false) KnowledgeBaseStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return knowledgeBaseService.listKnowledgeBases(actor, spaceId, status, page, pageSize);
    }

    @PostMapping("/spaces/{spaceId}/knowledge-bases")
    public ResponseEntity<KnowledgeBaseResponse> createKnowledgeBase(
            @PathVariable("spaceId") UUID spaceId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody CreateKnowledgeBaseRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return knowledgeBaseService.createKnowledgeBase(actor, spaceId, request, idempotencyKey);
    }

    @GetMapping("/knowledge-bases/{knowledgeBaseId}")
    public KnowledgeBaseResponse getKnowledgeBase(
            @PathVariable("knowledgeBaseId") UUID knowledgeBaseId
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return knowledgeBaseService.getKnowledgeBase(actor, knowledgeBaseId);
    }

    @PatchMapping("/knowledge-bases/{knowledgeBaseId}")
    public KnowledgeBaseResponse updateKnowledgeBase(
            @PathVariable("knowledgeBaseId") UUID knowledgeBaseId,
            @Valid @RequestBody UpdateKnowledgeBaseRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return knowledgeBaseService.updateKnowledgeBase(actor, knowledgeBaseId, request);
    }
}
