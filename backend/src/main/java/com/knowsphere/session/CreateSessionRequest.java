package com.knowsphere.session;

import java.util.UUID;

public record CreateSessionRequest(
        UUID spaceId,
        String title
) {
}
