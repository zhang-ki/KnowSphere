package com.knowsphere.resource;

import com.knowsphere.agent.AgentPort;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.knowledgebase.KnowledgeBaseEntity;
import com.knowsphere.knowledgebase.KnowledgeBaseRepository;
import com.knowsphere.knowledgebase.KnowledgeBaseService;
import com.knowsphere.knowledgebase.KnowledgeBaseStatus;
import com.knowsphere.messaging.OutboxRelayService;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.shared.IdempotencyService;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.shared.PaginationParams;
import com.knowsphere.shared.RequestCorrelation;
import com.knowsphere.space.SpaceAuthorizationService;
import com.knowsphere.space.SpaceStatus;
import com.knowsphere.storage.ObjectStorageKeyGenerator;
import com.knowsphere.storage.ObjectStoragePort;
import com.knowsphere.storage.StoredObjectContent;
import com.knowsphere.storage.StoredObjectMetadata;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

@Service
public class ResourceService {

    private static final Logger log = LoggerFactory.getLogger(ResourceService.class);
    private static final String REGISTRATION_MODE_METADATA_ONLY = "METADATA_ONLY";

    private final ResourceRepository resourceRepository;
    private final ResourceVersionRepository resourceVersionRepository;
    private final ResourceQueryRepository resourceQueryRepository;
    private final KnowledgeBaseRepository knowledgeBaseRepository;
    private final KnowledgeBaseService knowledgeBaseService;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final ObjectStoragePort objectStoragePort;
    private final ResourceUploadValidator uploadValidator;
    private final IdempotencyService idempotencyService;
    private final AuditService auditService;
    private final OutboxService outboxService;
    private final OutboxRelayService outboxRelayService;
    private final AgentPort agentPort;

    public ResourceService(
            ResourceRepository resourceRepository,
            ResourceVersionRepository resourceVersionRepository,
            ResourceQueryRepository resourceQueryRepository,
            KnowledgeBaseRepository knowledgeBaseRepository,
            KnowledgeBaseService knowledgeBaseService,
            SpaceAuthorizationService spaceAuthorizationService,
            ObjectStoragePort objectStoragePort,
            ResourceUploadValidator uploadValidator,
            IdempotencyService idempotencyService,
            AuditService auditService
    ) {
        this(
                resourceRepository,
                resourceVersionRepository,
                resourceQueryRepository,
                knowledgeBaseRepository,
                knowledgeBaseService,
                spaceAuthorizationService,
                objectStoragePort,
                uploadValidator,
                idempotencyService,
                auditService,
                null,
                null,
                null
        );
    }

    @Autowired
    public ResourceService(
            ResourceRepository resourceRepository,
            ResourceVersionRepository resourceVersionRepository,
            ResourceQueryRepository resourceQueryRepository,
            KnowledgeBaseRepository knowledgeBaseRepository,
            KnowledgeBaseService knowledgeBaseService,
            SpaceAuthorizationService spaceAuthorizationService,
            ObjectStoragePort objectStoragePort,
            ResourceUploadValidator uploadValidator,
            IdempotencyService idempotencyService,
            AuditService auditService,
            ObjectProvider<OutboxService> outboxServiceProvider,
            ObjectProvider<OutboxRelayService> outboxRelayServiceProvider,
            ObjectProvider<AgentPort> agentPortProvider
    ) {
        this.resourceRepository = resourceRepository;
        this.resourceVersionRepository = resourceVersionRepository;
        this.resourceQueryRepository = resourceQueryRepository;
        this.knowledgeBaseRepository = knowledgeBaseRepository;
        this.knowledgeBaseService = knowledgeBaseService;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.objectStoragePort = objectStoragePort;
        this.uploadValidator = uploadValidator;
        this.idempotencyService = idempotencyService;
        this.auditService = auditService;
        this.outboxService = outboxServiceProvider == null ? null : outboxServiceProvider.getIfAvailable();
        this.outboxRelayService = outboxRelayServiceProvider == null ? null : outboxRelayServiceProvider.getIfAvailable();
        this.agentPort = agentPortProvider == null ? null : agentPortProvider.getIfAvailable();
    }

    @Transactional(readOnly = true)
    public PageResponse<ResourceResponse> listResources(
            ActorPrincipal actor,
            UUID knowledgeBaseId,
            ResourceType type,
            ResourceStatus status,
            Boolean includeArchived,
            String keyword,
            Integer rawPage,
            Integer rawPageSize
    ) {
        knowledgeBaseService.requireReadableKnowledgeBase(knowledgeBaseId, actor.userId());
        if (keyword != null && keyword.length() > 120) {
            throw ApiException.invalidArgument(
                    "关键字 q 长度不能超过 120 个字符",
                    List.of(new ErrorDetail("q", "MAX_LENGTH_EXCEEDED", "QUERY_TOO_LONG", "搜索关键字过长"))
            );
        }
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        boolean includeArch = Boolean.TRUE.equals(includeArchived);
        return resourceQueryRepository.findResources(knowledgeBaseId, type, status, includeArch, keyword, pageable);
    }

    public ResponseEntity<ResourceResponse> registerResource(
            ActorPrincipal actor,
            UUID knowledgeBaseId,
            RegisterResourceRequest rawRequest,
            String idempotencyKey
    ) {
        KnowledgeBaseService.KnowledgeBaseAccessContext kbContext =
                knowledgeBaseService.requireResourceWritableKnowledgeBase(knowledgeBaseId, actor.userId());

        String normalizedDisplayName = normalizeDisplayName(rawRequest.displayName(), true);
        NormalizedSource validatedSource = validateAndNormalizeSource(rawRequest.type(), rawRequest.source());

        RegisterResourceRequest normalizedRequest = new RegisterResourceRequest(
                rawRequest.type(),
                normalizedDisplayName,
                new ResourceSourceSpecInput(
                        rawRequest.type() == RegisterableResourceType.WEB_PAGE ? validatedSource.sourceUri() : null,
                        rawRequest.type() == RegisterableResourceType.GIT_REPOSITORY ? validatedSource.sourceUri() : null,
                        validatedSource.branch(),
                        validatedSource.revisionHint()
                )
        );

        return idempotencyService.execute(
                actor.userId(),
                "POST",
                "/api/v1/knowledge-bases/" + knowledgeBaseId + "/resources",
                idempotencyKey,
                normalizedRequest,
                HttpStatus.CREATED,
                ResourceResponse.class,
                () -> registerResourceInternal(actor, kbContext.knowledgeBase().getId(), normalizedDisplayName, rawRequest.type(), validatedSource)
        );
    }

    public ResponseEntity<ResourceResponse> uploadFileResource(
            ActorPrincipal actor,
            UUID knowledgeBaseId,
            MultipartFile file,
            UUID targetResourceId,
            String rawDisplayName,
            String rawSourceRevision,
            String idempotencyKey
    ) {
        knowledgeBaseService.requireResourceWritableKnowledgeBase(knowledgeBaseId, actor.userId());

        if (targetResourceId != null) {
            ResourceEntity existing = resourceRepository.findById(targetResourceId)
                    .orElseThrow(() -> ApiException.notFound("目标资源不存在或当前不可见"));
            if (!existing.getKnowledgeBaseId().equals(knowledgeBaseId)) {
                throw ApiException.notFound("目标资源不存在或当前不可见");
            }
            requireMutableFileResourceForAppend(existing);
        }

        String explicitDisplayName = rawDisplayName == null ? null : normalizeDisplayName(rawDisplayName, false);
        String sourceRevision = normalizeOptionalToken(rawSourceRevision, "sourceRevision", 128);
        ResourceUploadValidator.ValidatedUpload validated = uploadValidator.validate(file);

        String effectiveNewDisplayName = explicitDisplayName != null
                ? explicitDisplayName
                : deriveDisplayNameFromFileName(validated.fileName());

        UploadIdempotencyPayload idempotencyPayload = new UploadIdempotencyPayload(
                knowledgeBaseId,
                targetResourceId,
                explicitDisplayName,
                sourceRevision,
                validated.fileName(),
                validated.mediaType(),
                validated.sizeBytes(),
                validated.checksumSha256()
        );

        return idempotencyService.execute(
                actor.userId(),
                "POST",
                "/api/v1/knowledge-bases/" + knowledgeBaseId + "/resources/upload",
                idempotencyKey,
                idempotencyPayload,
                HttpStatus.CREATED,
                ResourceResponse.class,
                () -> uploadFileInternal(
                        actor,
                        knowledgeBaseId,
                        file,
                        targetResourceId,
                        explicitDisplayName,
                        effectiveNewDisplayName,
                        sourceRevision,
                        validated
                )
        );
    }

    @Transactional(readOnly = true)
    public ResourceResponse getResource(ActorPrincipal actor, UUID resourceId) {
        ResourceEntity resource = requireReadableResourceEntity(resourceId, actor.userId());
        ResourceVersionEntity latestVersion = resource.getLatestVersionId() == null
                ? null
                : resourceVersionRepository.findById(resource.getLatestVersionId()).orElse(null);
        return ResourceResponse.from(resource, latestVersion);
    }

    @Transactional
    public ResourceResponse updateResource(
            ActorPrincipal actor,
            UUID resourceId,
            UpdateResourceRequest request
    ) {
        ResourceEntity lookup = resourceRepository.findById(resourceId)
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或当前不可见"));

        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(lookup.getSpaceId(), actor.userId());
        knowledgeBaseService.requireActiveSpace(spaceContext);

        KnowledgeBaseEntity kb = knowledgeBaseRepository.findById(lookup.getKnowledgeBaseId())
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));
        knowledgeBaseService.requireActiveKnowledgeBase(kb);

        if (request.displayName() == null && request.status() == null) {
            throw ApiException.invalidArgument(
                    "必须至少提供一个更新字段（displayName 或 status）",
                    List.of(new ErrorDetail(null, "EMPTY_PATCH", "AT_LEAST_ONE_FIELD_REQUIRED", "请提供需要更新的字段"))
            );
        }
        String normalizedDisplayName = request.displayName() == null
                ? null
                : normalizeDisplayName(request.displayName(), false);

        ResourceEntity lockedResource = resourceRepository.findByIdForUpdate(resourceId)
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或当前不可见"));

        if (lockedResource.getStatus() == ResourceStatus.DELETED) {
            throw immutableDeletedResource();
        }

        ResourceStatus targetStatus = request.status() == null ? null : request.status().toResourceStatus();
        if (targetStatus != null) {
            validateResourceStatusTransition(lockedResource.getType(), targetStatus);
        }

        if (lockedResource.getStatus() == ResourceStatus.ARCHIVED
                && (targetStatus == null || targetStatus == ResourceStatus.ARCHIVED)
                && normalizedDisplayName != null) {
            throw ApiException.invalidState(
                    "已归档资源需先恢复为活跃状态后再修改名称",
                    List.of(new ErrorDetail("status", "RESOURCE_ARCHIVED", "ARCHIVED_RESOURCE_IMMUTABLE", "请先恢复归档后再编辑资源"))
            );
        }

        ResourceStatus previousStatus = lockedResource.getStatus();
        Instant now = Instant.now();
        lockedResource.updateMetadata(normalizedDisplayName, targetStatus, now);
        resourceRepository.saveAndFlush(lockedResource);

        String auditAction = resolveResourceUpdateAuditAction(previousStatus, lockedResource.getStatus());
        auditService.record(
                actor.userId(),
                auditAction,
                "RESOURCE",
                lockedResource.getId(),
                lockedResource.getSpaceId(),
                Map.of(
                        "knowledgeBaseId", lockedResource.getKnowledgeBaseId().toString(),
                        "previousStatus", previousStatus.name(),
                        "newStatus", lockedResource.getStatus().name()
                )
        );

        ResourceVersionEntity latestVersion = lockedResource.getLatestVersionId() == null
                ? null
                : resourceVersionRepository.findById(lockedResource.getLatestVersionId()).orElse(null);
        return ResourceResponse.from(lockedResource, latestVersion);
    }

    @Transactional
    public ResourceResponse deleteResource(ActorPrincipal actor, UUID resourceId) {
        ResourceEntity lookup = resourceRepository.findById(resourceId)
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或当前不可见"));

        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(lookup.getSpaceId(), actor.userId());
        knowledgeBaseService.requireActiveSpace(spaceContext);

        ResourceEntity lockedResource = resourceRepository.findByIdForUpdate(resourceId)
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或当前不可见"));

        if (lockedResource.getStatus() == ResourceStatus.DELETED) {
            throw immutableDeletedResource();
        }

        ResourceStatus previousStatus = lockedResource.getStatus();
        Instant now = Instant.now();
        lockedResource.markDeleted(now);
        resourceRepository.saveAndFlush(lockedResource);

        resourceVersionRepository.markAllDeletedByResourceId(resourceId, ResourceVersionStatus.DELETED);

        auditService.record(
                actor.userId(),
                "RESOURCE_SOFT_DELETED",
                "RESOURCE",
                lockedResource.getId(),
                lockedResource.getSpaceId(),
                Map.of(
                        "knowledgeBaseId", lockedResource.getKnowledgeBaseId().toString(),
                        "type", lockedResource.getType().name(),
                        "previousStatus", previousStatus.name()
                )
        );

        enqueueExternalResourceDeleteIfEnabled(lockedResource);

        ResourceVersionEntity latestVersion = lockedResource.getLatestVersionId() == null
                ? null
                : resourceVersionRepository.findById(lockedResource.getLatestVersionId()).orElse(null);
        return ResourceResponse.from(lockedResource, latestVersion);
    }

    @Transactional(readOnly = true)
    public PageResponse<ResourceVersionResponse> listResourceVersions(
            ActorPrincipal actor,
            UUID resourceId,
            Integer rawPage,
            Integer rawPageSize
    ) {
        requireReadableResourceEntity(resourceId, actor.userId());
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.by(Sort.Direction.DESC, "versionNo"));
        Page<ResourceVersionResponse> page = resourceVersionRepository
                .findByResourceIdOrderByVersionNoDesc(resourceId, pageable)
                .map(ResourceVersionResponse::from);
        return PageResponse.from(page, pageable.getPageNumber() + 1, pageable.getPageSize());
    }

    /**
     * Controlled object-content read boundary. Re-evaluates space membership on every read
     * and never returns raw storage keys or local filesystem paths.
     */
    @Transactional(readOnly = true)
    public ResourceObjectContent loadResourceVersionContent(
            ActorPrincipal actor,
            UUID resourceId,
            UUID versionId
    ) {
        ResourceEntity resource = requireReadableResourceEntity(resourceId, actor.userId());
        if (resource.getType() != ResourceType.FILE) {
            throw ApiException.invalidState(
                    "仅文件类型资源支持读取对象内容",
                    List.of(new ErrorDetail("type", "NOT_A_FILE_RESOURCE", "FILE_CONTENT_UNAVAILABLE", "网页或仓库登记不包含平台存储文件"))
            );
        }
        if (resource.getStatus() == ResourceStatus.DELETED) {
            throw immutableDeletedResource();
        }
        ResourceVersionEntity version = resourceVersionRepository.findById(versionId)
                .filter(v -> v.getResourceId().equals(resourceId))
                .orElseThrow(() -> ApiException.notFound("请求的资源版本不存在或当前不可见"));
        if (version.getStatus() == ResourceVersionStatus.DELETED) {
            throw immutableDeletedResource();
        }
        if (version.getStatus() != ResourceVersionStatus.STORED) {
            throw ApiException.invalidState(
                    "当前资源版本状态不可读取",
                    List.of(new ErrorDetail("status", "VERSION_NOT_STORED", "VERSION_UNREADABLE", "资源版本尚未就绪"))
            );
        }
        StoredObjectContent stored = objectStoragePort.loadObject(version.getObjectKey());
        return new ResourceObjectContent(
                version.getId(),
                version.getResourceId(),
                version.getVersionNo(),
                version.getFileName(),
                version.getMediaType(),
                version.getSizeBytes(),
                version.getChecksumSha256(),
                stored.content()
        );
    }

    @Transactional(readOnly = true)
    public ResourceObjectContent loadLatestResourceContent(ActorPrincipal actor, UUID resourceId) {
        ResourceEntity resource = requireReadableResourceEntity(resourceId, actor.userId());
        if (resource.getLatestVersionId() == null) {
            throw ApiException.invalidState(
                    "当前资源没有可读取的存储版本",
                    List.of(new ErrorDetail("latestVersion", "NO_STORED_VERSION", "FILE_CONTENT_UNAVAILABLE", "资源暂无文件版本"))
            );
        }
        return loadResourceVersionContent(actor, resourceId, resource.getLatestVersionId());
    }

    /**
     * Space-scoped internal read boundary used by the token-authenticated sync endpoint
     * (never exposed via browser proxy and never leaks raw object storage keys or host paths).
     */
    @Transactional(readOnly = true)
    public ResourceObjectContent loadInternalResourceVersionContent(
            UUID spaceId,
            UUID resourceId,
            UUID versionId
    ) {
        ResourceEntity resource = resourceRepository.findById(resourceId)
                .filter(r -> r.getSpaceId().equals(spaceId))
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或不属于指定空间"));
        if (resource.getType() != ResourceType.FILE || resource.getStatus() == ResourceStatus.DELETED) {
            throw ApiException.notFound("请求的资源不可用于内容同步");
        }
        ResourceVersionEntity version = resourceVersionRepository.findById(versionId)
                .filter(v -> v.getResourceId().equals(resourceId))
                .orElseThrow(() -> ApiException.notFound("请求的资源版本不存在"));
        if (version.getStatus() != ResourceVersionStatus.STORED) {
            throw ApiException.invalidState(
                    "当前资源版本状态不可读取",
                    List.of(new ErrorDetail("status", "VERSION_NOT_STORED", "VERSION_UNREADABLE", "资源版本尚未就绪"))
            );
        }
        StoredObjectContent stored = objectStoragePort.loadObject(version.getObjectKey());
        return new ResourceObjectContent(
                version.getId(),
                version.getResourceId(),
                version.getVersionNo(),
                version.getFileName(),
                version.getMediaType(),
                version.getSizeBytes(),
                version.getChecksumSha256(),
                stored.content()
        );
    }

    private ResourceResponse registerResourceInternal(
            ActorPrincipal actor,
            UUID knowledgeBaseId,
            String displayName,
            RegisterableResourceType type,
            NormalizedSource source
    ) {
        KnowledgeBaseEntity kb = knowledgeBaseRepository.findByIdForUpdate(knowledgeBaseId)
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(kb.getSpaceId(), actor.userId());
        knowledgeBaseService.requireActiveSpace(spaceContext);
        knowledgeBaseService.requireActiveKnowledgeBase(kb);

        Instant now = Instant.now();
        UUID resourceId = UUID.randomUUID();
        ResourceEntity entity = new ResourceEntity(
                resourceId,
                kb.getId(),
                kb.getSpaceId(),
                type.toResourceType(),
                displayName,
                source.sourceUri(),
                source.branch(),
                source.revisionHint(),
                REGISTRATION_MODE_METADATA_ONLY,
                ResourceStatus.REGISTERED,
                AgentSyncStatus.NOT_APPLICABLE,
                null,
                actor.userId(),
                now,
                now,
                null,
                null
        );
        resourceRepository.saveAndFlush(entity);

        auditService.record(
                actor.userId(),
                "RESOURCE_REGISTERED",
                "RESOURCE",
                resourceId,
                kb.getSpaceId(),
                Map.of(
                        "knowledgeBaseId", kb.getId().toString(),
                        "type", entity.getType().name(),
                        "displayName", entity.getDisplayName()
                )
        );

        return ResourceResponse.from(entity, null);
    }

    private ResourceResponse uploadFileInternal(
            ActorPrincipal actor,
            UUID knowledgeBaseId,
            MultipartFile file,
            UUID targetResourceId,
            String explicitDisplayName,
            String effectiveNewDisplayName,
            String sourceRevision,
            ResourceUploadValidator.ValidatedUpload validated
    ) {
        KnowledgeBaseEntity kb = knowledgeBaseRepository.findByIdForUpdate(knowledgeBaseId)
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(kb.getSpaceId(), actor.userId());
        knowledgeBaseService.requireActiveSpace(spaceContext);
        knowledgeBaseService.requireActiveKnowledgeBase(kb);

        Instant now = Instant.now();
        boolean isNewResource = (targetResourceId == null);
        ResourceEntity resource;
        int versionNo;

        if (isNewResource) {
            UUID newResourceId = UUID.randomUUID();
            resource = new ResourceEntity(
                    newResourceId,
                    kb.getId(),
                    kb.getSpaceId(),
                    ResourceType.FILE,
                    effectiveNewDisplayName,
                    null,
                    null,
                    null,
                    null,
                    ResourceStatus.STORED,
                    AgentSyncStatus.SYNC_PENDING_CONTRACT,
                    null,
                    actor.userId(),
                    now,
                    now,
                    null,
                    null
            );
            resourceRepository.saveAndFlush(resource);
            versionNo = 1;
        } else {
            resource = resourceRepository.findByIdForUpdate(targetResourceId)
                    .orElseThrow(() -> ApiException.notFound("目标资源不存在或当前不可见"));
            if (!resource.getKnowledgeBaseId().equals(knowledgeBaseId)) {
                throw ApiException.notFound("目标资源不存在或当前不可见");
            }
            requireMutableFileResourceForAppend(resource);
            versionNo = resourceVersionRepository.findMaxVersionNo(resource.getId()) + 1;
        }

        UUID versionId = UUID.randomUUID();
        String objectKey = ObjectStorageKeyGenerator.forResourceVersion(
                kb.getSpaceId(),
                kb.getId(),
                resource.getId(),
                versionNo,
                versionId
        );

        StoredObjectMetadata stored;
        try (InputStream contentStream = file.getInputStream()) {
            stored = objectStoragePort.putObject(
                    objectKey,
                    contentStream,
                    validated.sizeBytes(),
                    validated.mediaType()
            );
        } catch (IOException ex) {
            throw ApiException.invalidArgument(
                    "读取上传文件流失败",
                    List.of(new ErrorDetail("file", "UNREADABLE_UPLOAD", "FILE_READ_FAILED", "请重试文件上传"))
            );
        }

        registerObjectCompensationOnRollback(objectKey, actor.userId(), resource.getId(), versionId);

        if (!validated.checksumSha256().equals(stored.checksumSha256())) {
            throw new IllegalStateException("Uploaded object checksum mismatch");
        }

        ResourceVersionEntity version = new ResourceVersionEntity(
                versionId,
                resource.getId(),
                versionNo,
                sourceRevision,
                objectKey,
                validated.fileName(),
                validated.mediaType(),
                validated.sizeBytes(),
                validated.checksumSha256(),
                ResourceVersionStatus.STORED,
                actor.userId(),
                now
        );
        resourceVersionRepository.saveAndFlush(version);

        resource.attachLatestVersion(version.getId(), explicitDisplayName, now);
        resourceRepository.saveAndFlush(resource);

        auditService.record(
                actor.userId(),
                "RESOURCE_FILE_UPLOADED",
                "RESOURCE",
                resource.getId(),
                kb.getSpaceId(),
                Map.of(
                        "knowledgeBaseId", kb.getId().toString(),
                        "versionId", version.getId().toString(),
                        "versionNo", versionNo,
                        "mediaType", validated.mediaType(),
                        "sizeBytes", validated.sizeBytes(),
                        "checksumSha256", validated.checksumSha256()
                )
        );

        enqueueExternalResourceSyncIfEnabled(kb, resource, version);

        return ResourceResponse.from(resource, version);
    }

    private void enqueueExternalResourceSyncIfEnabled(
            KnowledgeBaseEntity kb,
            ResourceEntity resource,
            ResourceVersionEntity version
    ) {
        if (outboxService == null || agentPort == null || agentPort.isMockMode()) {
            return;
        }
        String payloadRef = "/api/v1/internal/spaces/" + kb.getSpaceId()
                + "/resources/" + resource.getId()
                + "/versions/" + version.getId()
                + "/content";
        Map<String, Object> syncPayload = new LinkedHashMap<>();
        syncPayload.put("resourceId", resource.getId().toString());
        syncPayload.put("versionId", version.getId().toString());
        syncPayload.put("versionNo", version.getVersionNo());
        syncPayload.put("knowledgeBaseId", kb.getId().toString());
        syncPayload.put("spaceId", kb.getSpaceId().toString());
        syncPayload.put("displayName", resource.getDisplayName());
        syncPayload.put("fileName", version.getFileName());
        syncPayload.put("mediaType", version.getMediaType());
        syncPayload.put("sizeBytes", version.getSizeBytes());
        syncPayload.put("checksumSha256", version.getChecksumSha256());

        outboxService.enqueueInTransaction(
                "RESOURCE",
                resource.getId(),
                kb.getSpaceId(),
                "RESOURCE_UPLOADED",
                version.getId(),
                payloadRef,
                syncPayload
        );

        if (outboxRelayService != null && TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    try {
                        outboxRelayService.runOnce();
                    } catch (RuntimeException ignored) {
                        // Scheduled RelayTicker retries PENDING outbox records automatically.
                    }
                }
            });
        }
    }

    private void enqueueExternalResourceDeleteIfEnabled(ResourceEntity resource) {
        if (outboxService == null
                || agentPort == null
                || agentPort.isMockMode()
                || resource.getType() != ResourceType.FILE) {
            return;
        }
        Map<String, Object> deletePayload = new LinkedHashMap<>();
        deletePayload.put("resourceId", resource.getId().toString());
        deletePayload.put("knowledgeBaseId", resource.getKnowledgeBaseId().toString());
        deletePayload.put("spaceId", resource.getSpaceId().toString());
        deletePayload.put("displayName", resource.getDisplayName());

        outboxService.enqueueInTransaction(
                "RESOURCE",
                resource.getId(),
                resource.getSpaceId(),
                "RESOURCE_DELETED",
                UUID.randomUUID(),
                "",
                deletePayload
        );

        if (outboxRelayService != null && TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    try {
                        outboxRelayService.runOnce();
                    } catch (RuntimeException ignored) {
                        // Scheduled RelayTicker retries PENDING outbox records automatically.
                    }
                }
            });
        }
    }

    private void registerObjectCompensationOnRollback(
            String objectKey,
            UUID actorUserId,
            UUID resourceId,
            UUID versionId
    ) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            return;
        }
        String requestId = RequestCorrelation.currentRequestId();
        String traceId = RequestCorrelation.currentTraceId();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) {
                    try {
                        boolean deleted = objectStoragePort.deleteObject(objectKey);
                        log.warn(
                                "Compensated orphan object after DB rollback: deleted={}, resourceId={}, versionId={}, objectKey={}, actorUserId={}, requestId={}, traceId={}",
                                deleted, resourceId, versionId, objectKey, actorUserId, requestId, traceId
                        );
                    } catch (RuntimeException cleanupEx) {
                        log.error(
                                "ORPHAN_OBJECT_COMPENSATION_FAILED: manual/GC cleanup required for objectKey={}, resourceId={}, versionId={}, actorUserId={}, requestId={}, traceId={}",
                                objectKey, resourceId, versionId, actorUserId, requestId, traceId, cleanupEx
                        );
                    }
                }
            }
        });
    }

    private ResourceEntity requireReadableResourceEntity(UUID resourceId, UUID userId) {
        ResourceEntity resource = resourceRepository.findById(resourceId)
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或当前不可见"));
        spaceAuthorizationService.requireMember(resource.getSpaceId(), userId);
        return resource;
    }

    private void requireMutableFileResourceForAppend(ResourceEntity resource) {
        if (resource.getType() != ResourceType.FILE) {
            throw ApiException.invalidState(
                    "仅 FILE 类型资源支持通过上传追加版本",
                    List.of(new ErrorDetail("resourceId", "INVALID_RESOURCE_TYPE", "ONLY_FILE_RESOURCE_VERSIONABLE", "网页或仓库资源不支持文件版本追加"))
            );
        }
        if (resource.getStatus() == ResourceStatus.DELETED) {
            throw immutableDeletedResource();
        }
        if (resource.getStatus() == ResourceStatus.ARCHIVED) {
            throw ApiException.invalidState(
                    "当前资源处于已归档状态，禁止追加版本",
                    List.of(new ErrorDetail("status", "RESOURCE_ARCHIVED", "ARCHIVED_RESOURCE_IMMUTABLE", "请先恢复归档后再上传新版本"))
            );
        }
    }

    private void validateResourceStatusTransition(ResourceType type, ResourceStatus targetStatus) {
        if (targetStatus == ResourceStatus.ARCHIVED) {
            return;
        }
        if (type == ResourceType.FILE && targetStatus != ResourceStatus.STORED) {
            throw ApiException.invalidState(
                    "FILE 类型资源仅可恢复为 STORED 状态或归档为 ARCHIVED",
                    List.of(new ErrorDetail("status", "INVALID_TRANSITION", "INVALID_RESOURCE_STATUS_TRANSITION", "FILE 资源不允许转为 REGISTERED"))
            );
        }
        if ((type == ResourceType.WEB_PAGE || type == ResourceType.GIT_REPOSITORY)
                && targetStatus != ResourceStatus.REGISTERED) {
            throw ApiException.invalidState(
                    "登记型资源仅可恢复为 REGISTERED 状态或归档为 ARCHIVED",
                    List.of(new ErrorDetail("status", "INVALID_TRANSITION", "INVALID_RESOURCE_STATUS_TRANSITION", "非文件资源不允许转为 STORED"))
            );
        }
    }

    private NormalizedSource validateAndNormalizeSource(
            RegisterableResourceType type,
            ResourceSourceSpecInput source
    ) {
        if (source == null) {
            throw ApiException.invalidArgument(
                    "资源来源元数据不能为空",
                    List.of(new ErrorDetail("source", "REQUIRED", "SOURCE_REQUIRED", "请提供 source 字段"))
            );
        }
        return switch (type) {
            case WEB_PAGE -> {
                if (source.repositoryUrl() != null || source.branch() != null || source.revisionHint() != null) {
                    throw ApiException.invalidArgument(
                            "WEB_PAGE 资源不允许提供 Git 仓库专属字段",
                            List.of(new ErrorDetail("source", "INVALID_COMBINATION", "UNEXPECTED_GIT_SOURCE_FIELDS", "WEB_PAGE 仅接受 source.url"))
                    );
                }
                String cleanUrl = ResourceUrlValidator.validateWebPageUrl(source.url());
                yield new NormalizedSource(cleanUrl, null, null);
            }
            case GIT_REPOSITORY -> {
                if (source.url() != null) {
                    throw ApiException.invalidArgument(
                            "GIT_REPOSITORY 资源不允许提供 source.url 字段",
                            List.of(new ErrorDetail("source.url", "INVALID_COMBINATION", "UNEXPECTED_WEB_URL_FIELD", "GIT_REPOSITORY 请使用 source.repositoryUrl"))
                    );
                }
                String cleanRepoUrl = ResourceUrlValidator.validateGitRepositoryUrl(source.repositoryUrl());
                String branch = normalizeOptionalToken(source.branch(), "source.branch", 128);
                String revisionHint = normalizeOptionalToken(source.revisionHint(), "source.revisionHint", 128);
                yield new NormalizedSource(cleanRepoUrl, branch, revisionHint);
            }
        };
    }

    private String normalizeDisplayName(String rawName, boolean required) {
        if (rawName == null) {
            if (required) {
                throw ApiException.invalidArgument(
                        "资源名称不能为空",
                        List.of(new ErrorDetail("displayName", "REQUIRED", "INVALID_DISPLAY_NAME", "请提供资源名称"))
                );
            }
            return null;
        }
        String trimmed = rawName.trim();
        if (trimmed.isEmpty() || trimmed.length() > 200) {
            throw ApiException.invalidArgument(
                    "资源名称长度必须在 1 到 200 个字符之间",
                    List.of(new ErrorDetail("displayName", "INVALID_LENGTH", "INVALID_DISPLAY_NAME", "资源名称不合法"))
            );
        }
        return trimmed;
    }

    private String deriveDisplayNameFromFileName(String fileName) {
        return fileName.length() <= 200 ? fileName : fileName.substring(0, 200);
    }

    private String normalizeOptionalToken(String rawValue, String fieldName, int maxLength) {
        if (rawValue == null) {
            return null;
        }
        String trimmed = rawValue.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.length() > maxLength) {
            throw ApiException.invalidArgument(
                    fieldName + " 长度不能超过 " + maxLength + " 个字符",
                    List.of(new ErrorDetail(fieldName, "MAX_LENGTH_EXCEEDED", "FIELD_TOO_LONG", "字段超出最大长度限制"))
            );
        }
        for (int i = 0; i < trimmed.length(); i++) {
            char ch = trimmed.charAt(i);
            if (ch < 0x20 || ch == 0x7F) {
                throw ApiException.invalidArgument(
                        fieldName + " 包含非法控制字符",
                        List.of(new ErrorDetail(fieldName, "INVALID_FORMAT", "CONTROL_CHAR_REJECTED", "字段包含不可见控制字符"))
                );
            }
        }
        return trimmed;
    }

    private String resolveResourceUpdateAuditAction(ResourceStatus previous, ResourceStatus current) {
        if (previous != ResourceStatus.ARCHIVED && current == ResourceStatus.ARCHIVED) {
            return "RESOURCE_ARCHIVED";
        }
        if (previous == ResourceStatus.ARCHIVED && current != ResourceStatus.ARCHIVED) {
            return "RESOURCE_RESTORED";
        }
        return "RESOURCE_UPDATED";
    }

    private ApiException immutableDeletedResource() {
        return ApiException.invalidState(
                "当前资源处于已删除状态，禁止修改或追加版本",
                List.of(new ErrorDetail(
                        "status",
                        "RESOURCE_DELETED",
                        "IMMUTABLE_DELETED_RESOURCE",
                        "已逻辑删除的资源不可再修改或上传新版本"
                ))
        );
    }

    private record NormalizedSource(String sourceUri, String branch, String revisionHint) {
    }

    private record UploadIdempotencyPayload(
            UUID knowledgeBaseId,
            UUID resourceId,
            String explicitDisplayName,
            String sourceRevision,
            String fileName,
            String mediaType,
            long sizeBytes,
            String checksumSha256
    ) {
    }
}
