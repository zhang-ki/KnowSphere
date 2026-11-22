package com.knowsphere.organization;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.shared.IdempotencyService;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.shared.PaginationParams;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrganizationService {

    private final OrganizationRepository organizationRepository;
    private final OrganizationMemberRepository organizationMemberRepository;
    private final IdempotencyService idempotencyService;
    private final AuditService auditService;

    public OrganizationService(
            OrganizationRepository organizationRepository,
            OrganizationMemberRepository organizationMemberRepository,
            IdempotencyService idempotencyService,
            AuditService auditService
    ) {
        this.organizationRepository = organizationRepository;
        this.organizationMemberRepository = organizationMemberRepository;
        this.idempotencyService = idempotencyService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<OrganizationResponse> listOrganizations(
            ActorPrincipal actor,
            Integer rawPage,
            Integer rawPageSize
    ) {
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        Page<OrganizationResponse> page = organizationRepository
                .findVisibleOrganizations(actor.userId(), pageable)
                .map(OrganizationResponse::from);
        return PageResponse.from(page, pageable.getPageNumber() + 1, pageable.getPageSize());
    }

    @Transactional(readOnly = true)
    public List<OrganizationResponse> listAllVisibleOrganizations(UUID userId) {
        return organizationRepository.findAllVisibleOrganizations(userId).stream()
                .map(OrganizationResponse::from)
                .toList();
    }

    public ResponseEntity<OrganizationResponse> createOrganization(
            ActorPrincipal actor,
            CreateOrganizationRequest rawRequest,
            String idempotencyKey
    ) {
        String trimmedName = rawRequest.name().trim();
        if (trimmedName.isEmpty() || trimmedName.length() > 120) {
            throw ApiException.invalidArgument(
                    "组织名称长度必须在 1 到 120 个字符之间",
                    List.of(new ErrorDetail("name", "INVALID_LENGTH", "INVALID_ORG_NAME", "组织名称不合法"))
            );
        }
        CreateOrganizationRequest normalized = new CreateOrganizationRequest(trimmedName, rawRequest.slug());

        return idempotencyService.execute(
                actor.userId(),
                "POST",
                "/api/v1/organizations",
                idempotencyKey,
                normalized,
                HttpStatus.CREATED,
                OrganizationResponse.class,
                () -> createOrganizationInternal(actor, normalized)
        );
    }

    @Transactional(readOnly = true)
    public OrganizationResponse getOrganization(ActorPrincipal actor, UUID organizationId) {
        OrganizationEntity organization = requireVisibleOrganization(organizationId, actor.userId());
        return OrganizationResponse.from(organization);
    }

    @Transactional(readOnly = true)
    public OrganizationEntity requireVisibleOrganization(UUID organizationId, UUID userId) {
        return organizationRepository.findVisibleOrganizationById(organizationId, userId)
                .orElseThrow(() -> ApiException.notFound("请求的组织不存在或当前不可见"));
    }

    @Transactional(readOnly = true)
    public OrganizationEntity requireTeamSpaceCreationPermission(UUID organizationId, UUID userId) {
        OrganizationEntity organization = requireVisibleOrganization(organizationId, userId);

        OrganizationMemberEntity orgMember = organizationMemberRepository
                .findByOrganizationIdAndUserIdAndStatus(organizationId, userId, OrganizationMemberStatus.ACTIVE)
                .orElseThrow(() -> ApiException.forbidden(
                        "当前用户无权在该组织下创建团队空间",
                        List.of(new ErrorDetail(
                                "organizationId",
                                "INSUFFICIENT_ORG_ROLE",
                                "ORG_ADMIN_REQUIRED",
                                "只有组织管理员或创建者可创建团队空间"
                        ))
                ));

        if (orgMember.getRole() != OrganizationMemberRole.OWNER
                && orgMember.getRole() != OrganizationMemberRole.ADMIN) {
            throw ApiException.forbidden(
                    "当前用户无权在该组织下创建团队空间",
                    List.of(new ErrorDetail(
                            "organizationId",
                            "INSUFFICIENT_ORG_ROLE",
                            "ORG_ADMIN_REQUIRED",
                            "只有组织管理员或创建者可创建团队空间"
                    ))
            );
        }

        if (organization.getStatus() != OrganizationStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "组织处于已归档状态，不允许创建新空间",
                    List.of(new ErrorDetail("organizationId", "ORG_ARCHIVED", "ARCHIVED_ORGANIZATION", "组织已归档"))
            );
        }

        return organization;
    }

    private OrganizationResponse createOrganizationInternal(
            ActorPrincipal actor,
            CreateOrganizationRequest request
    ) {
        if (organizationRepository.existsBySlug(request.slug())) {
            throw ApiException.conflict(
                    "组织 slug 已存在",
                    List.of(new ErrorDetail("slug", "ALREADY_EXISTS", "SLUG_ALREADY_TAKEN", "请使用唯一的组织 slug"))
            );
        }

        Instant now = Instant.now();
        UUID orgId = UUID.randomUUID();
        OrganizationEntity org = new OrganizationEntity(
                orgId,
                request.name(),
                request.slug(),
                OrganizationStatus.ACTIVE,
                actor.userId(),
                now,
                now
        );

        try {
            organizationRepository.saveAndFlush(org);
        } catch (DataIntegrityViolationException ex) {
            throw ApiException.conflict(
                    "组织 slug 已存在",
                    List.of(new ErrorDetail("slug", "ALREADY_EXISTS", "SLUG_ALREADY_TAKEN", "请使用唯一的组织 slug"))
            );
        }

        OrganizationMemberEntity ownerMember = new OrganizationMemberEntity(
                UUID.randomUUID(),
                orgId,
                actor.userId(),
                OrganizationMemberRole.OWNER,
                OrganizationMemberStatus.ACTIVE,
                now,
                now
        );
        organizationMemberRepository.save(ownerMember);

        auditService.record(
                actor.userId(),
                "ORGANIZATION_CREATED",
                "ORGANIZATION",
                orgId,
                null,
                Map.of("slug", request.slug(), "name", request.name())
        );

        return OrganizationResponse.from(org);
    }
}
