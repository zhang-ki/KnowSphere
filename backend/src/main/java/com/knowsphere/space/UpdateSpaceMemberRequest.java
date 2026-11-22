package com.knowsphere.space;

public record UpdateSpaceMemberRequest(
        SpaceRole role,
        MembershipStatus status
) {
}
