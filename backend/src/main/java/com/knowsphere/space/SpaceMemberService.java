package com.knowsphere.space;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.IdentityProvisioningService;
import com.knowsphere.identity.UserEntity;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.shared.IdempotencyService;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.shared.PaginationParams;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SpaceMemberService {

    private final SpaceRepository spaceRepository;
    private final SpaceMemberRepository spaceMemberRepository;
    private final SpaceMemberQueryRepository spaceMemberQueryRepository;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final IdentityProvisioningService identityProvisioningService;
    private final IdempotencyService idempotencyService;
    private final AuditService auditService;

    public SpaceMemberService(
            SpaceRepository spaceRepository,
            SpaceMemberRepository spaceMemberRepository,
            SpaceMemberQueryRepository spaceMemberQueryRepository,
            SpaceAuthorizationService spaceAuthorizationService,
            IdentityProvisioningService identityProvisioningService,
            IdempotencyService idempotencyService,
            AuditService auditService
    ) {
        this.spaceRepository = spaceRepository;
        this.spaceMemberRepository = spaceMemberRepository;
        this.spaceMemberQueryRepository = spaceMemberQueryRepository;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.identityProvisioningService = identityProvisioningService;
        this.idempotencyService = idempotencyService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<SpaceMemberResponse> listMembers(
            ActorPrincipal actor,
            UUID spaceId,
            MembershipStatus status,
            Integer rawPage,
            Integer rawPageSize
    ) {
        spaceAuthorizationService.requireMember(spaceId, actor.userId());
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        return spaceMemberQueryRepository.findMembers(spaceId, status, pageable);
    }

    public ResponseEntity<SpaceMemberResponse> addMember(
            ActorPrincipal actor,
            UUID spaceId,
            AddSpaceMemberRequest request,
            String idempotencyKey
    ) {
        spaceAuthorizationService.requireManageMembers(spaceId, actor.userId());
        return idempotencyService.execute(
                actor.userId(),
                "POST",
                "/api/v1/spaces/" + spaceId + "/members",
                idempotencyKey,
                request,
                HttpStatus.CREATED,
                SpaceMemberResponse.class,
                () -> addMemberInternal(actor, spaceId, request)
        );
    }

    @Transactional
    public SpaceMemberResponse updateMember(
            ActorPrincipal actor,
            UUID spaceId,
            UUID targetUserId,
            UpdateSpaceMemberRequest request
    ) {
        if (request.role() == null && request.status() == null) {
            throw ApiException.invalidArgument(
                    "必须至少提供 role 或 status 中的一个更新字段",
                    List.of(new ErrorDetail(null, "EMPTY_PATCH", "AT_LEAST_ONE_FIELD_REQUIRED", "请提供需要更新的角色或状态"))
            );
        }

        SpaceEntity space = spaceRepository.findByIdForUpdate(spaceId)
                .orElseThrow(() -> ApiException.notFound("请求的空间不存在或当前不可见"));
        SpaceMemberEntity actorMember = requireActiveManagerForLockedSpace(spaceId, actor.userId());
        requireMutableTeamSpace(space);

        SpaceMemberEntity targetMember = spaceMemberRepository.findBySpaceIdAndUserId(spaceId, targetUserId)
                .orElseThrow(() -> ApiException.notFound("目标成员不存在"));

        if (actorMember.getRole() != SpaceRole.OWNER) {
            if (targetMember.getRole() == SpaceRole.OWNER || request.role() == SpaceRole.OWNER) {
                throw ApiException.forbidden(
                        "管理员无权变更或授予 OWNER 角色",
                        List.of(new ErrorDetail("role", "INSUFFICIENT_ROLE", "OWNER_REQUIRED", "仅空间 OWNER 可管理 OWNER 角色"))
                );
            }
        }

        validateStatusTransition(targetMember, request);

        SpaceRole effectiveRole = request.role() != null ? request.role() : targetMember.getRole();
        MembershipStatus effectiveStatus = request.status() != null ? request.status() : targetMember.getStatus();

        boolean wasActiveOwner = targetMember.getStatus() == MembershipStatus.ACTIVE
                && targetMember.getRole() == SpaceRole.OWNER;
        boolean remainsActiveOwner = effectiveStatus == MembershipStatus.ACTIVE
                && effectiveRole == SpaceRole.OWNER;

        if (wasActiveOwner && !remainsActiveOwner) {
            long activeOwners = spaceMemberRepository.countBySpaceIdAndRoleAndStatus(
                    spaceId,
                    SpaceRole.OWNER,
                    MembershipStatus.ACTIVE
            );
            if (activeOwners <= 1) {
                throw ApiException.invalidState(
                        "不能降级或移除空间的最后一个所有者",
                        List.of(new ErrorDetail(
                                "role",
                                "LAST_OWNER_PROTECTED",
                                "CANNOT_REMOVE_LAST_OWNER",
                                "团队空间至少保留一名活跃的 OWNER"
                        ))
                );
            }
        }

        Instant now = Instant.now();
        SpaceRole previousRole = targetMember.getRole();
        MembershipStatus previousStatus = targetMember.getStatus();
        targetMember.update(request.role(), request.status(), now);
        spaceMemberRepository.saveAndFlush(targetMember);

        UserEntity targetUser = identityProvisioningService.getUserOrThrow(targetUserId);
        String auditAction = effectiveStatus == MembershipStatus.REMOVED
                ? "SPACE_MEMBER_REMOVED"
                : "SPACE_MEMBER_UPDATED";
        auditService.record(
                actor.userId(),
                auditAction,
                "SPACE_MEMBER",
                targetMember.getId(),
                spaceId,
                Map.of(
                        "targetUserId", targetUserId.toString(),
                        "previousRole", previousRole.name(),
                        "newRole", effectiveRole.name(),
                        "previousStatus", previousStatus.name(),
                        "newStatus", effectiveStatus.name()
                )
        );

        return SpaceMemberResponse.from(targetMember, targetUser);
    }

    private SpaceMemberResponse addMemberInternal(
            ActorPrincipal actor,
            UUID spaceId,
            AddSpaceMemberRequest request
    ) {
        SpaceEntity space = spaceRepository.findByIdForUpdate(spaceId)
                .orElseThrow(() -> ApiException.notFound("请求的空间不存在或当前不可见"));
        SpaceMemberEntity actorMember = requireActiveManagerForLockedSpace(spaceId, actor.userId());
        requireMutableTeamSpace(space);

        if (!actorMember.getRole().canAssignRole(request.role())) {
            throw ApiException.forbidden(
                    "管理员无权授予 OWNER 角色",
                    List.of(new ErrorDetail("role", "INSUFFICIENT_ROLE", "OWNER_REQUIRED", "仅空间 OWNER 可添加 OWNER 成员"))
            );
        }

        UserEntity targetUser = identityProvisioningService.getActiveUserOrThrow(request.userId());
        Instant now = Instant.now();

        Optional<SpaceMemberEntity> existingOpt = spaceMemberRepository.findBySpaceIdAndUserId(spaceId, targetUser.getId());
        SpaceMemberEntity saved;
        if (existingOpt.isPresent()) {
            SpaceMemberEntity existing = existingOpt.get();
            if (existing.getStatus() != MembershipStatus.REMOVED) {
                throw ApiException.conflict(
                        "该用户已是当前空间的活跃成员",
                        List.of(new ErrorDetail("userId", "ALREADY_MEMBER", "MEMBER_ALREADY_EXISTS", "请勿重复添加空间成员"))
                );
            }
            existing.reactivate(request.role(), actor.userId(), now);
            saved = spaceMemberRepository.saveAndFlush(existing);
        } else {
            SpaceMemberEntity created = new SpaceMemberEntity(
                    UUID.randomUUID(),
                    spaceId,
                    targetUser.getId(),
                    request.role(),
                    MembershipStatus.ACTIVE,
                    actor.userId(),
                    now,
                    now
            );
            saved = spaceMemberRepository.saveAndFlush(created);
        }

        auditService.record(
                actor.userId(),
                "SPACE_MEMBER_ADDED",
                "SPACE_MEMBER",
                saved.getId(),
                spaceId,
                Map.of(
                        "targetUserId", targetUser.getId().toString(),
                        "role", request.role().name()
                )
        );

        return SpaceMemberResponse.from(saved, targetUser);
    }

    private SpaceMemberEntity requireActiveManagerForLockedSpace(UUID spaceId, UUID userId) {
        SpaceMemberEntity member = spaceMemberRepository
                .findBySpaceIdAndUserIdAndStatus(spaceId, userId, MembershipStatus.ACTIVE)
                .orElseThrow(() -> ApiException.notFound("请求的空间不存在或当前不可见"));
        if (!member.getRole().canManageMembers()) {
            throw ApiException.forbidden(
                    "只有空间所有者或管理员可执行成员管理操作",
                    List.of(new ErrorDetail(
                            "spaceId",
                            "INSUFFICIENT_ROLE",
                            "ROLE_ADMIN_OR_OWNER_REQUIRED",
                            "只有空间所有者或管理员可执行成员管理操作"
                    ))
            );
        }
        return member;
    }

    private void requireMutableTeamSpace(SpaceEntity space) {
        if (space.getType() != SpaceType.TEAM) {
            throw ApiException.invalidState(
                    "个人空间不支持成员管理操作",
                    List.of(new ErrorDetail("spaceId", "PERSONAL_SPACE_IMMUTABLE", "PERSONAL_SPACE_NO_MEMBERSHIP_EDIT", "个人空间仅限所有者本人"))
            );
        }
        if (space.getStatus() != SpaceStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "空间处于已归档状态，不允许变更成员",
                    List.of(new ErrorDetail("spaceId", "SPACE_ARCHIVED", "ARCHIVED_SPACE", "空间已归档"))
            );
        }
    }

    private void validateStatusTransition(SpaceMemberEntity targetMember, UpdateSpaceMemberRequest request) {
        if (targetMember.getStatus() == MembershipStatus.REMOVED
                && request.status() != MembershipStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "已移除成员需先恢复为 ACTIVE 状态后方可修改角色",
                    List.of(new ErrorDetail("status", "MEMBER_REMOVED", "REMOVED_MEMBER_IMMUTABLE", "不能直接修改已移除成员的角色"))
            );
        }
        if (targetMember.getStatus() == MembershipStatus.ACTIVE
                && request.status() == MembershipStatus.INVITED) {
            throw ApiException.invalidState(
                    "活跃成员不能回退为 INVITED 状态",
                    List.of(new ErrorDetail("status", "INVALID_TRANSITION", "ACTIVE_TO_INVITED_FORBIDDEN", "不允许将活跃成员状态改为 INVITED"))
            );
        }
    }
}
