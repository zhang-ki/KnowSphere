package com.knowsphere.session;

public record UpdateSessionRequest(
        String title,
        SessionStatus status
) {
}
