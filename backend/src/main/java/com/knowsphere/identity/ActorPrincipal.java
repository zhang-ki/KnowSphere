package com.knowsphere.identity;

import java.util.UUID;
import org.springframework.security.core.AuthenticatedPrincipal;

public record ActorPrincipal(
        UUID userId,
        String externalSubject,
        String displayName,
        String email,
        UserStatus status
) implements AuthenticatedPrincipal {

    @Override
    public String getName() {
        return userId.toString();
    }

    public static ActorPrincipal from(UserEntity user) {
        return new ActorPrincipal(
                user.getId(),
                user.getExternalSubject(),
                user.getDisplayName(),
                user.getEmail(),
                user.getStatus()
        );
    }

    public UserSummaryResponse toSummary() {
        return new UserSummaryResponse(userId, externalSubject, displayName, email, status);
    }
}
