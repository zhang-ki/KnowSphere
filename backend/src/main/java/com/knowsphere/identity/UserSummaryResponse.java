package com.knowsphere.identity;

import java.util.UUID;

public record UserSummaryResponse(
        UUID id,
        String externalSubject,
        String displayName,
        String email,
        UserStatus status
) {
}
