package com.knowsphere.space;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.organization.OrganizationEntity;
import com.knowsphere.organization.OrganizationResponse;
import com.knowsphere.organization.OrganizationService;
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
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class SpaceService {

    private static final String DEFAULT_PERSONAL_SPACE_NAME = "我的个人空间";

    private final SpaceRepository spaceRepository;
    private final SpaceMemberRepository spaceMemberRepository;
    private final SpaceQueryRepository spaceQueryRepository;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final OrganizationService organizationService;
    private final IdempotencyService idempotencyService;
    private final AuditService auditService;
    private final TransactionTemplate requiresNewTx;
    private final TransactionTemplate readOnlyTx;

    public SpaceService(
            SpaceRepository spaceRepository,
            SpaceMemberRepository spaceMemberRepository,
            SpaceQueryRepository spaceQueryRepository,
            SpaceAuthorizationService spaceAuthorizationService,
            OrganizationService organizationService,
            IdempotencyService idempotencyService,
            AuditService auditService,
            PlatformTransactionManager transactionManager
    ) {
        this.spaceRepository = spaceRepository;
        this.spaceMemberRepository = spaceMemberRepository;
        this.spaceQueryRepository = spaceQueryRepository;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.organizationService = organizationService;
        this.idempotencyService = idempotencyService;
        this.auditService = auditService;
        this.requiresNewTx = new TransactionTemplate(transactionManager);
        this.requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readOnlyTx = new TransactionTemplate(transactionManager);
        this.readOnlyTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readOnlyTx.setReadOnly(true);
    }

    public CurrentActorResponse getCurrentActorContext(ActorPrincipal actor) {
        SpaceEntity personalSpace = ensurePersonalSpace(actor.userId());
        List<SpaceResponse> spaces = readOnlyTx.execute(
                status -> spaceQueryRepository.findAllAccessibleSpaces(actor.userId())
        );
        List<OrganizationResponse> organizations = organizationService.listAllVisibleOrganizations(actor.userId());
        return new CurrentActorResponse(
                actor.toSummary(),
                personalSpace.getId(),
                spaces,
                organizations
        );
    }

    public SpaceEntity ensurePersonalSpace(UUID userId) {
        Optional<SpaceEntity> existing = readOnlyTx.execute(
                status -> spaceRepository.findByPersonalOwnerUserId(userId)
        );
        if (existing != null && existing.isPresent()) {
            return existing.get();
        }

        try {
            return requiresNewTx.execute(status -> {
                Instant now = Instant.now();
                UUID spaceId = UUID.randomUUID();
                SpaceEntity space = new SpaceEntity(
                        spaceId,
                        DEFAULT_PERSONAL_SPACE_NAME,
                        SpaceType.PERSONAL,
                        userId,
                        null,
                        userId,
                        SpaceStatus.ACTIVE,
                        now,
                        now
                );
                spaceRepository.saveAndFlush(space);

                SpaceMemberEntity ownerMembership = new SpaceMemberEntity(
                        UUID.randomUUID(),
                        spaceId,
                        userId,
                        SpaceRole.OWNER,
                        MembershipStatus.ACTIVE,
                        null,
                        now,
                        now
                );
                spaceMemberRepository.saveAndFlush(ownerMembership);

                auditService.record(
                        userId,
                        "PERSONAL_SPACE_INITIALIZED",
                        "SPACE",
                        spaceId,
                        spaceId,
                        Map.of("type", SpaceType.PERSONAL.name())
                );
                return space;
            });
        } catch (DataIntegrityViolationException ex) {
            return readOnlyTx.execute(status ->
                    spaceRepository.findByPersonalOwnerUserId(userId).orElseThrow(() -> ex)
            );
        }
    }

    @Transactional(readOnly = true)
    public PageResponse<SpaceResponse> listSpaces(
            ActorPrincipal actor,
            SpaceType type,
            UUID organizationId,
            SpaceStatus status,
            Integer rawPage,
            Integer rawPageSize
    ) {
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        return spaceQueryRepository.findAccessibleSpaces(actor.userId(), type, organizationId, status, pageable);
    }

    @Transactional(readOnly = true)
    public PageResponse<SpaceResponse> listOrganizationSpaces(
            ActorPrincipal actor,
            UUID organizationId,
            SpaceStatus status,
            Integer rawPage,
            Integer rawPageSize
    ) {
        organizationService.requireVisibleOrganization(organizationId, actor.userId());
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        return spaceQueryRepository.findAccessibleSpaces(actor.userId(), null, organizationId, status, pageable);
    }

    public ResponseEntity<SpaceResponse> createSpace(
            ActorPrincipal actor,
            CreateSpaceRequest rawRequest,
            String idempotencyKey
    ) {
        String trimmedName = rawRequest.name().trim();
        if (trimmedName.isEmpty() || trimmedName.length() > 120) {
            throw ApiException.invalidArgument(
                    "空间名称长度必须在 1 到 120 个字符之间",
                    List.of(new ErrorDetail("name", "INVALID_LENGTH", "INVALID_SPACE_NAME", "空间名称不合法"))
            );
        }

        validateSpaceOrgConsistency(rawRequest.type(), rawRequest.organizationId());
        CreateSpaceRequest normalized = new CreateSpaceRequest(
                trimmedName,
                rawRequest.type(),
                rawRequest.organizationId()
        );

        return idempotencyService.execute(
                actor.userId(),
                "POST",
                "/api/v1/spaces",
                idempotencyKey,
                normalized,
                HttpStatus.CREATED,
                SpaceResponse.class,
                () -> createSpaceInternal(actor, normalized)
        );
    }

    @Transactional(readOnly = true)
    public SpaceResponse getSpace(ActorPrincipal actor, UUID spaceId) {
        SpaceAuthorizationService.SpaceAccessContext context =
                spaceAuthorizationService.requireMember(spaceId, actor.userId());
        return SpaceResponse.from(context.space(), context.role());
    }

    @Transactional
    public SpaceResponse updateSpace(ActorPrincipal actor, UUID spaceId, UpdateSpaceRequest rawRequest) {
        if (rawRequest == null || (rawRequest.name() == null && rawRequest.status() == null)) {
            throw ApiException.invalidArgument(
                    "至少需要提供 name 或 status 中的一项更新字段",
                    List.of(new ErrorDetail("body", "EMPTY_PATCH", "EMPTY_SPACE_PATCH", "未提供可更新字段"))
            );
        }

        SpaceAuthorizationService.SpaceAccessContext context =
                spaceAuthorizationService.requireManageSpace(spaceId, actor.userId());
        SpaceEntity space = context.space();

        String normalizedName = null;
        if (rawRequest.name() != null) {
            normalizedName = rawRequest.name().trim();
            if (normalizedName.isEmpty() || normalizedName.length() > 120) {
                throw ApiException.invalidArgument(
                        "空间名称长度必须在 1 到 120 个字符之间",
                        List.of(new ErrorDetail("name", "INVALID_LENGTH", "INVALID_SPACE_NAME", "空间名称不合法"))
                );
            }
        }

        SpaceStatus nextStatus = rawRequest.status();
        if (nextStatus == SpaceStatus.ARCHIVED && space.getType() == SpaceType.PERSONAL) {
            throw ApiException.invalidState(
                    "个人空间不支持归档",
                    List.of(new ErrorDetail(
                            "status",
                            "INVALID_STATE",
                            "PERSONAL_SPACE_CANNOT_ARCHIVE",
                            "个人空间不可归档"
                    ))
            );
        }

        SpaceStatus previousStatus = space.getStatus();
        Instant now = Instant.now();
        space.update(normalizedName, nextStatus, now);
        spaceRepository.save(space);

        String auditAction = "SPACE_UPDATED";
        if (nextStatus != null && nextStatus != previousStatus) {
            auditAction = nextStatus == SpaceStatus.ARCHIVED ? "SPACE_ARCHIVED" : "SPACE_RESTORED";
        }
        auditService.record(
                actor.userId(),
                auditAction,
                "SPACE",
                spaceId,
                spaceId,
                Map.of(
                        "name", space.getName(),
                        "type", space.getType().name(),
                        "previousStatus", previousStatus.name(),
                        "status", space.getStatus().name()
                )
        );
        return SpaceResponse.from(space, context.role());
    }

    private void validateSpaceOrgConsistency(SpaceType type, UUID organizationId) {
        if (type == SpaceType.PERSONAL && organizationId != null) {
            throw ApiException.invalidArgument(
                    "PERSONAL 空间的 organizationId 必须为 null",
                    List.of(new ErrorDetail(
                            "organizationId",
                            "INVALID_COMBINATION",
                            "PERSONAL_SPACE_CANNOT_HAVE_ORG",
                            "个人空间不能关联组织"
                    ))
            );
        }
        if (type == SpaceType.TEAM && organizationId == null) {
            throw ApiException.invalidArgument(
                    "TEAM 空间必须提供有效的 organizationId",
                    List.of(new ErrorDetail(
                            "organizationId",
                            "REQUIRED",
                            "REQUIRED_FOR_TEAM_SPACE",
                            "团队空间必须指定所属组织"
                    ))
            );
        }
    }

    private SpaceResponse createSpaceInternal(ActorPrincipal actor, CreateSpaceRequest request) {
        if (request.type() == SpaceType.PERSONAL) {
            if (spaceRepository.findByPersonalOwnerUserId(actor.userId()).isPresent()) {
                throw ApiException.conflict(
                        "当前用户已拥有个人空间",
                        List.of(new ErrorDetail(
                                "type",
                                "ALREADY_EXISTS",
                                "PERSONAL_SPACE_ALREADY_EXISTS",
                                "每个用户仅允许拥有一个个人空间"
                        ))
                );
            }
        } else {
            OrganizationEntity org = organizationService.requireTeamSpaceCreationPermission(
                    request.organizationId(),
                    actor.userId()
            );
            request = new CreateSpaceRequest(request.name(), SpaceType.TEAM, org.getId());
        }

        Instant now = Instant.now();
        UUID spaceId = UUID.randomUUID();
        SpaceEntity space = new SpaceEntity(
                spaceId,
                request.name(),
                request.type(),
                actor.userId(),
                request.type() == SpaceType.TEAM ? request.organizationId() : null,
                request.type() == SpaceType.PERSONAL ? actor.userId() : null,
                SpaceStatus.ACTIVE,
                now,
                now
        );

        try {
            spaceRepository.saveAndFlush(space);
        } catch (DataIntegrityViolationException ex) {
            if (request.type() == SpaceType.PERSONAL) {
                throw ApiException.conflict(
                        "当前用户已拥有个人空间",
                        List.of(new ErrorDetail(
                                "type",
                                "ALREADY_EXISTS",
                                "PERSONAL_SPACE_ALREADY_EXISTS",
                                "每个用户仅允许拥有一个个人空间"
                        ))
                );
            }
            throw ex;
        }

        SpaceMemberEntity ownerMember = new SpaceMemberEntity(
                UUID.randomUUID(),
                spaceId,
                actor.userId(),
                SpaceRole.OWNER,
                MembershipStatus.ACTIVE,
                null,
                now,
                now
        );
        spaceMemberRepository.save(ownerMember);

        auditService.record(
                actor.userId(),
                "SPACE_CREATED",
                "SPACE",
                spaceId,
                spaceId,
                request.organizationId() == null
                        ? Map.of("type", request.type().name(), "name", request.name())
                        : Map.of(
                                "type", request.type().name(),
                                "name", request.name(),
                                "organizationId", request.organizationId().toString()
                        )
        );

        return SpaceResponse.from(space, SpaceRole.OWNER);
    }
}
