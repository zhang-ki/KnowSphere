package com.knowsphere.space;

public record UpdateSpaceRequest(
        String name,
        SpaceStatus status
) {
}
