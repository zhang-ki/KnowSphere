package com.knowsphere.auth;

import com.knowsphere.space.CurrentActorResponse;
import java.time.Instant;
import java.util.UUID;

public final class AuthDtos {

    private AuthDtos() {
    }

    public record SendCodeRequest(
            String email,
            String purpose
    ) {
    }

    public record SendCodeResponse(
            String email,
            String purpose,
            int expiresInSeconds,
            int cooldownSeconds,
            String message
    ) {
    }

    public record RegisterRequest(
            String email,
            String code,
            String password,
            String displayName,
            String organizationName
    ) {
    }

    public record LoginPasswordRequest(
            String email,
            String password
    ) {
    }

    public record LoginCodeRequest(
            String email,
            String code
    ) {
    }

    public record AuthResult(
            String rawSessionToken,
            Instant expiresAt,
            CurrentActorResponse actor,
            int acceptedInvitations
    ) {
    }

    public record AuthResponse(
            CurrentActorResponse actor,
            Instant sessionExpiresAt,
            int acceptedInvitations
    ) {
    }

    public record CreateOrgInvitationRequest(
            String email,
            String orgRole,
            UUID spaceId,
            String spaceRole
    ) {
    }

    public record OrgInvitationResponse(
            UUID id,
            UUID organizationId,
            UUID spaceId,
            String email,
            String orgRole,
            String spaceRole,
            String status,
            Instant createdAt,
            Instant acceptedAt
    ) {
        static OrgInvitationResponse from(OrganizationInvitationEntity entity) {
            return new OrgInvitationResponse(
                    entity.getId(),
                    entity.getOrganizationId(),
                    entity.getSpaceId(),
                    entity.getEmailNormalized(),
                    entity.getOrgRole(),
                    entity.getSpaceRole(),
                    entity.getStatus(),
                    entity.getCreatedAt(),
                    entity.getAcceptedAt()
            );
        }
    }
}
