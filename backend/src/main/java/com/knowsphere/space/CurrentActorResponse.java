package com.knowsphere.space;

import com.knowsphere.identity.UserSummaryResponse;
import com.knowsphere.organization.OrganizationResponse;
import java.util.List;
import java.util.UUID;

public record CurrentActorResponse(
        UserSummaryResponse user,
        UUID personalSpaceId,
        List<SpaceResponse> spaces,
        List<OrganizationResponse> organizations
) {
}
