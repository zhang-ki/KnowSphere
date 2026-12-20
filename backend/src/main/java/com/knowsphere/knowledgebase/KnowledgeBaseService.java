package com.knowsphere.knowledgebase;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.shared.IdempotencyService;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.shared.PaginationParams;
import com.knowsphere.space.SpaceAuthorizationService;
import com.knowsphere.space.SpaceStatus;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class KnowledgeBaseService {

    private final KnowledgeBaseRepository knowledgeBaseRepository;
    private final KnowledgeBaseQueryRepository knowledgeBaseQueryRepository;
    private final KnowledgeBaseResourceCountPort resourceCountPort;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final IdempotencyService idempotencyService;
    private final AuditService auditService;

    public KnowledgeBaseService(
            KnowledgeBaseRepository knowledgeBaseRepository,
            KnowledgeBaseQueryRepository knowledgeBaseQueryRepository,
            KnowledgeBaseResourceCountPort resourceCountPort,
            SpaceAuthorizationService spaceAuthorizationService,
            IdempotencyService idempotencyService,
            AuditService auditService
    ) {
        this.knowledgeBaseRepository = knowledgeBaseRepository;
        this.knowledgeBaseQueryRepository = knowledgeBaseQueryRepository;
        this.resourceCountPort = resourceCountPort;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.idempotencyService = idempotencyService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<KnowledgeBaseResponse> listKnowledgeBases(
            ActorPrincipal actor,
            UUID spaceId,
            KnowledgeBaseStatus status,
            Integer rawPage,
            Integer rawPageSize
    ) {
        spaceAuthorizationService.requireMember(spaceId, actor.userId());
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        return knowledgeBaseQueryRepository.findBySpace(spaceId, status, pageable);
    }

    public ResponseEntity<KnowledgeBaseResponse> createKnowledgeBase(
            ActorPrincipal actor,
            UUID spaceId,
            CreateKnowledgeBaseRequest rawRequest,
            String idempotencyKey
    ) {
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireManageKnowledgeBases(spaceId, actor.userId());
        requireActiveSpace(spaceContext);

        String trimmedName = normalizeName(rawRequest.name());
        String normalizedDescription = rawRequest.description() == null ? null : rawRequest.description().trim();
        if (normalizedDescription != null && normalizedDescription.length() > 2000) {
            throw ApiException.invalidArgument(
                    "知识库描述长度不能超过 2000 个字符",
                    List.of(new ErrorDetail("description", "MAX_LENGTH_EXCEEDED", "INVALID_DESCRIPTION", "知识库描述过长"))
            );
        }

        CreateKnowledgeBaseRequest normalized = new CreateKnowledgeBaseRequest(trimmedName, normalizedDescription);
        return idempotencyService.execute(
                actor.userId(),
                "POST",
                "/api/v1/spaces/" + spaceId + "/knowledge-bases",
                idempotencyKey,
                normalized,
                HttpStatus.CREATED,
                KnowledgeBaseResponse.class,
                () -> createKnowledgeBaseInternal(actor, spaceId, normalized)
        );
    }

    @Transactional(readOnly = true)
    public KnowledgeBaseResponse getKnowledgeBase(ActorPrincipal actor, UUID knowledgeBaseId) {
        KnowledgeBaseAccessContext context = requireReadableKnowledgeBase(knowledgeBaseId, actor.userId());
        var counts = resourceCountPort.countResourceReadiness(knowledgeBaseId);
        return KnowledgeBaseResponse.from(context.knowledgeBase(), counts);
    }

    @Transactional
    public KnowledgeBaseResponse updateKnowledgeBase(
            ActorPrincipal actor,
            UUID knowledgeBaseId,
            UpdateKnowledgeBaseRequest request
    ) {
        KnowledgeBaseEntity kbLookup = knowledgeBaseRepository.findById(knowledgeBaseId)
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));

        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireManageKnowledgeBases(kbLookup.getSpaceId(), actor.userId());
        requireActiveSpace(spaceContext);

        if (request.getName() == null && !request.isDescriptionProvided() && request.getStatus() == null) {
            throw ApiException.invalidArgument(
                    "必须至少提供一个更新字段（name、description 或 status）",
                    List.of(new ErrorDetail(null, "EMPTY_PATCH", "AT_LEAST_ONE_FIELD_REQUIRED", "请提供需要更新的字段"))
            );
        }

        String normalizedName = request.getName() != null ? normalizeName(request.getName()) : null;
        String normalizedDescription = null;
        if (request.isDescriptionProvided() && request.getDescription() != null) {
            normalizedDescription = request.getDescription().trim();
            if (normalizedDescription.length() > 2000) {
                throw ApiException.invalidArgument(
                        "知识库描述长度不能超过 2000 个字符",
                        List.of(new ErrorDetail("description", "MAX_LENGTH_EXCEEDED", "INVALID_DESCRIPTION", "知识库描述过长"))
                );
            }
        }

        KnowledgeBaseEntity lockedKb = knowledgeBaseRepository.findByIdForUpdate(knowledgeBaseId)
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));

        if (lockedKb.getStatus() == KnowledgeBaseStatus.ARCHIVED
                && request.getStatus() != KnowledgeBaseStatus.ACTIVE
                && (normalizedName != null || request.isDescriptionProvided())) {
            throw ApiException.invalidState(
                    "已归档的知识库需先恢复为 ACTIVE 状态后再修改名称或说明",
                    List.of(new ErrorDetail("status", "KB_ARCHIVED", "ARCHIVED_KB_IMMUTABLE", "已归档知识库不允许直接编辑元数据"))
            );
        }

        KnowledgeBaseStatus previousStatus = lockedKb.getStatus();
        Instant now = Instant.now();
        lockedKb.update(normalizedName, request.isDescriptionProvided(), normalizedDescription, request.getStatus(), now);
        knowledgeBaseRepository.saveAndFlush(lockedKb);

        String auditAction = resolveUpdateAuditAction(previousStatus, lockedKb.getStatus());
        auditService.record(
                actor.userId(),
                auditAction,
                "KNOWLEDGE_BASE",
                lockedKb.getId(),
                lockedKb.getSpaceId(),
                Map.of(
                        "name", lockedKb.getName(),
                        "previousStatus", previousStatus.name(),
                        "newStatus", lockedKb.getStatus().name()
                )
        );

        var counts = resourceCountPort.countResourceReadiness(lockedKb.getId());
        return KnowledgeBaseResponse.from(lockedKb, counts);
    }

    @Transactional(readOnly = true)
    public KnowledgeBaseAccessContext requireReadableKnowledgeBase(UUID knowledgeBaseId, UUID userId) {
        KnowledgeBaseEntity kb = knowledgeBaseRepository.findById(knowledgeBaseId)
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireMember(kb.getSpaceId(), userId);
        return new KnowledgeBaseAccessContext(kb, spaceContext);
    }

    @Transactional(readOnly = true)
    public KnowledgeBaseAccessContext requireResourceWritableKnowledgeBase(UUID knowledgeBaseId, UUID userId) {
        KnowledgeBaseEntity kb = knowledgeBaseRepository.findById(knowledgeBaseId)
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(kb.getSpaceId(), userId);
        requireActiveSpace(spaceContext);
        requireActiveKnowledgeBase(kb);
        return new KnowledgeBaseAccessContext(kb, spaceContext);
    }

    @Transactional(readOnly = true)
    public KnowledgeBaseEntity requireKnowledgeBaseInSpace(UUID knowledgeBaseId, UUID spaceId) {
        return knowledgeBaseRepository.findByIdAndSpaceId(knowledgeBaseId, spaceId)
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));
    }

    @Transactional(readOnly = true)
    public KnowledgeBaseEntity requireActiveKnowledgeBaseInSpace(UUID knowledgeBaseId, UUID spaceId) {
        KnowledgeBaseEntity kb = requireKnowledgeBaseInSpace(knowledgeBaseId, spaceId);
        requireActiveKnowledgeBase(kb);
        return kb;
    }

    public void requireActiveSpace(SpaceAuthorizationService.SpaceAccessContext spaceContext) {
        if (spaceContext.space().getStatus() != SpaceStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "空间处于已归档状态，不允许变更知识库或资源",
                    List.of(new ErrorDetail("spaceId", "SPACE_ARCHIVED", "ARCHIVED_SPACE", "空间已归档"))
            );
        }
    }

    public void requireActiveKnowledgeBase(KnowledgeBaseEntity kb) {
        if (kb.getStatus() != KnowledgeBaseStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "当前知识库处于已归档状态，不允许新增或修改资源",
                    List.of(new ErrorDetail("knowledgeBaseId", "KB_ARCHIVED", "ARCHIVED_KNOWLEDGE_BASE", "知识库已归档"))
            );
        }
    }

    private KnowledgeBaseResponse createKnowledgeBaseInternal(
            ActorPrincipal actor,
            UUID spaceId,
            CreateKnowledgeBaseRequest request
    ) {
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireManageKnowledgeBases(spaceId, actor.userId());
        requireActiveSpace(spaceContext);

        Instant now = Instant.now();
        UUID kbId = UUID.randomUUID();
        KnowledgeBaseEntity entity = new KnowledgeBaseEntity(
                kbId,
                spaceId,
                request.name(),
                request.description(),
                KnowledgeBaseStatus.ACTIVE,
                actor.userId(),
                now,
                now
        );
        knowledgeBaseRepository.saveAndFlush(entity);

        auditService.record(
                actor.userId(),
                "KNOWLEDGE_BASE_CREATED",
                "KNOWLEDGE_BASE",
                kbId,
                spaceId,
                Map.of("name", entity.getName())
        );

        return KnowledgeBaseResponse.from(entity, KnowledgeBaseResourceCountPort.ResourceReadinessCounts.ZERO);
    }

    private String normalizeName(String rawName) {
        if (rawName == null) {
            throw ApiException.invalidArgument(
                    "知识库名称不能为空",
                    List.of(new ErrorDetail("name", "REQUIRED", "INVALID_KNOWLEDGE_BASE_NAME", "请提供知识库名称"))
            );
        }
        String trimmed = rawName.trim();
        if (trimmed.isEmpty() || trimmed.length() > 120) {
            throw ApiException.invalidArgument(
                    "知识库名称长度必须在 1 到 120 个字符之间",
                    List.of(new ErrorDetail("name", "INVALID_LENGTH", "INVALID_KNOWLEDGE_BASE_NAME", "知识库名称不合法"))
            );
        }
        return trimmed;
    }

    private String resolveUpdateAuditAction(KnowledgeBaseStatus previous, KnowledgeBaseStatus current) {
        if (previous != KnowledgeBaseStatus.ARCHIVED && current == KnowledgeBaseStatus.ARCHIVED) {
            return "KNOWLEDGE_BASE_ARCHIVED";
        }
        if (previous == KnowledgeBaseStatus.ARCHIVED && current == KnowledgeBaseStatus.ACTIVE) {
            return "KNOWLEDGE_BASE_RESTORED";
        }
        return "KNOWLEDGE_BASE_UPDATED";
    }

    public record KnowledgeBaseAccessContext(
            KnowledgeBaseEntity knowledgeBase,
            SpaceAuthorizationService.SpaceAccessContext spaceContext
    ) {
    }
}
