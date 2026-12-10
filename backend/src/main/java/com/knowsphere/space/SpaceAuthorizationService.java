package com.knowsphere.space;

import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorDetail;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SpaceAuthorizationService {

    private final SpaceRepository spaceRepository;
    private final SpaceMemberRepository spaceMemberRepository;

    public SpaceAuthorizationService(
            SpaceRepository spaceRepository,
            SpaceMemberRepository spaceMemberRepository
    ) {
        this.spaceRepository = spaceRepository;
        this.spaceMemberRepository = spaceMemberRepository;
    }

    @Transactional(readOnly = true)
    public SpaceAccessContext requireMember(UUID spaceId, UUID userId) {
        SpaceEntity space = spaceRepository.findById(spaceId)
                .orElseThrow(() -> ApiException.notFound("请求的空间不存在或当前不可见"));

        SpaceMemberEntity member = spaceMemberRepository
                .findBySpaceIdAndUserIdAndStatus(spaceId, userId, MembershipStatus.ACTIVE)
                .orElseThrow(() -> ApiException.notFound("请求的空间不存在或当前不可见"));

        return new SpaceAccessContext(space, member);
    }

    @Transactional(readOnly = true)
    public SpaceAccessContext requireRole(
            UUID spaceId,
            UUID userId,
            Set<SpaceRole> allowedRoles,
            String forbiddenMessage,
            String detailCode
    ) {
        SpaceAccessContext context = requireMember(spaceId, userId);
        if (!allowedRoles.contains(context.role())) {
            throw ApiException.forbidden(
                    forbiddenMessage,
                    List.of(new ErrorDetail("spaceId", "INSUFFICIENT_ROLE", detailCode, forbiddenMessage))
            );
        }
        return context;
    }

    @Transactional(readOnly = true)
    public SpaceAccessContext requireManageMembers(UUID spaceId, UUID userId) {
        return requireRole(
                spaceId,
                userId,
                EnumSet.of(SpaceRole.OWNER, SpaceRole.ADMIN),
                "只有空间所有者或管理员可执行成员管理操作",
                "ROLE_ADMIN_OR_OWNER_REQUIRED"
        );
    }

    @Transactional(readOnly = true)
    public SpaceAccessContext requireManageSpace(UUID spaceId, UUID userId) {
        return requireRole(
                spaceId,
                userId,
                EnumSet.of(SpaceRole.OWNER, SpaceRole.ADMIN),
                "只有空间所有者或管理员可执行空间管理操作",
                "ROLE_ADMIN_OR_OWNER_REQUIRED"
        );
    }

    @Transactional(readOnly = true)
    public SpaceAccessContext requireManageKnowledgeBases(UUID spaceId, UUID userId) {
        return requireRole(
                spaceId,
                userId,
                EnumSet.of(SpaceRole.OWNER, SpaceRole.ADMIN, SpaceRole.EDITOR),
                "当前角色无权管理空间知识库",
                "ROLE_EDITOR_OR_ABOVE_REQUIRED"
        );
    }

    @Transactional(readOnly = true)
    public SpaceAccessContext requireWriteAccess(UUID spaceId, UUID userId) {
        return requireRole(
                spaceId,
                userId,
                EnumSet.of(SpaceRole.OWNER, SpaceRole.ADMIN, SpaceRole.EDITOR, SpaceRole.CONTRIBUTOR),
                "VIEWER 角色不能创建资源或发起任务",
                "ROLE_VIEWER_READ_ONLY"
        );
    }

    public record SpaceAccessContext(SpaceEntity space, SpaceMemberEntity membership) {
        public SpaceRole role() {
            return membership.getRole();
        }
    }
}
