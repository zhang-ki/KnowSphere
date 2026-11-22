package com.knowsphere.space;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/me")
public class MeController {

    private final CurrentActorService currentActorService;
    private final SpaceService spaceService;

    public MeController(
            CurrentActorService currentActorService,
            SpaceService spaceService
    ) {
        this.currentActorService = currentActorService;
        this.spaceService = spaceService;
    }

    @GetMapping
    public CurrentActorResponse getCurrentActor() {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return spaceService.getCurrentActorContext(actor);
    }
}
