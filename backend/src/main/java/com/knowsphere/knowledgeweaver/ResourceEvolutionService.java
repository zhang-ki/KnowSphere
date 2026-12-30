package com.knowsphere.knowledgeweaver;

import static com.knowsphere.knowledgeweaver.ResourceResponseMapper.textOrNull;
import com.fasterxml.jackson.databind.JsonNode;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.knowledgebase.KnowledgeBaseEntity;
import com.knowsphere.knowledgebase.KnowledgeBaseRepository;
import com.knowsphere.knowledgebase.KnowledgeBaseService;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.RefreshResourceRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceCallGraphResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceContextReadRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceContextReadResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceGrepRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceGrepResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceOutlineResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceRefreshResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceVersionDiffRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceVersionDiffResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.SourceRevisionListResponse;
import com.knowsphere.resource.AgentSyncStatus;
import com.knowsphere.resource.ResourceEntity;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceService;
import com.knowsphere.resource.ResourceSyncOutbox;
import com.knowsphere.resource.ResourceStatus;
import com.knowsphere.resource.ResourceSyncStage;
import com.knowsphere.resource.ResourceSyncStateService;
import com.knowsphere.resource.ResourceType;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.space.SpaceAuthorizationService;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Authorized KnowSphere proxy & orchestration service for KnowledgeWeaver evolution and
 * code/document inspection capabilities (GitHub refresh, SourceRevisions, 5-layer Diff,
 * Outline, Context Read, Grep, Call Graph).
 *
 * <p>Every operation strictly enforces KnowSphere space/KB RBAC before scoping downstream
 * KnowledgeWeaver calls to {@code corpus_id = spaceId} and {@code source_id = externalSourceId}.
 */
@Service
public class ResourceEvolutionService {

    private static final Set<String> VALID_REF_KINDS = Set.of("branch", "tag", "commit");
    private static final Set<String> VALID_DETAIL_LEVELS = Set.of("summary", "standard", "full");
    private static final Set<String> VALID_CONTEXT_MODES = Set.of("parent", "surrounding", "range");
    private static final Set<String> VALID_CALL_DIRECTIONS = Set.of("callers", "callees", "both");
    private final ResourceRepository resourceRepository;
    private final KnowledgeBaseRepository knowledgeBaseRepository;
    private final KnowledgeBaseService knowledgeBaseService;
    private final ResourceService resourceService;
    private final ResourceSyncStateService resourceSyncStateService;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final KnowledgeWeaverClient kwClient;
    private final AuditService auditService;
    private final ResourceSyncOutbox syncOutbox;
    private final ResourceResponseMapper responses;

    public ResourceEvolutionService(
            ResourceRepository resourceRepository,
            KnowledgeBaseRepository knowledgeBaseRepository,
            KnowledgeBaseService knowledgeBaseService,
            ResourceService resourceService,
            ResourceSyncStateService resourceSyncStateService,
            SpaceAuthorizationService spaceAuthorizationService,
            KnowledgeWeaverClient kwClient,
            AuditService auditService,
            ResourceSyncOutbox syncOutbox,
            ResourceResponseMapper responses
    ) {
        this.resourceRepository = resourceRepository;
        this.knowledgeBaseRepository = knowledgeBaseRepository;
        this.knowledgeBaseService = knowledgeBaseService;
        this.resourceService = resourceService;
        this.resourceSyncStateService = resourceSyncStateService;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.kwClient = kwClient;
        this.auditService = auditService;
        this.syncOutbox = syncOutbox;
        this.responses = responses;
    }

    @Transactional
    public ResourceRefreshResponse refreshGitRepository(
            ActorPrincipal actor,
            UUID resourceId,
            RefreshResourceRequest rawRequest
    ) {
        ResourceEntity lookup = resourceRepository.findById(resourceId)
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或当前不可见"));

        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(lookup.getSpaceId(), actor.userId());
        knowledgeBaseService.requireActiveSpace(spaceContext);

        KnowledgeBaseEntity kb = knowledgeBaseRepository.findById(lookup.getKnowledgeBaseId())
                .orElseThrow(() -> ApiException.notFound("请求的知识库不存在或当前不可见"));
        knowledgeBaseService.requireActiveKnowledgeBase(kb);

        ResourceEntity resource = resourceRepository.findByIdForUpdate(resourceId)
                .orElseThrow(() -> ApiException.notFound("请求的资源不存在或当前不可见"));

        if (resource.getStatus() == ResourceStatus.DELETED) {
            throw ApiException.invalidState(
                    "当前资源处于已删除状态，禁止刷新",
                    List.of(new ErrorDetail("status", "RESOURCE_DELETED", "IMMUTABLE_DELETED_RESOURCE", "已逻辑删除的资源不可刷新"))
            );
        }
        if (resource.getStatus() == ResourceStatus.ARCHIVED) {
            throw ApiException.invalidState(
                    "当前资源处于已归档状态，请先恢复后再刷新",
                    List.of(new ErrorDetail("status", "RESOURCE_ARCHIVED", "ARCHIVED_RESOURCE_IMMUTABLE", "请先恢复归档后再刷新"))
            );
        }
        if (resource.getType() == ResourceType.FILE) {
            resourceService.triggerStoredFileSync(actor, kb, resource);
            return new ResourceRefreshResponse(
                    resource.getId(),
                    resource.getExternalSourceId(),
                    AgentSyncStatus.SYNC_PENDING,
                    true,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    "queued",
                    resource.getUpdatedAt()
            );
        }
        if (resource.getType() != ResourceType.GIT_REPOSITORY) {
            throw ApiException.invalidState(
                    "仅 GIT_REPOSITORY 或已存储的 FILE 类型资源支持发起刷新同步",
                    List.of(new ErrorDetail("type", "INVALID_RESOURCE_TYPE", "ONLY_GIT_REPOSITORY_REFRESHABLE", "仅 Git 仓库或文件资源可执行刷新同步"))
            );
        }
        if (Boolean.TRUE.equals(resource.getSourceIsPrivate())) {
            throw ApiException.invalidState("当前仅支持刷新公开 GitHub 仓库。");
        }

        String requestedRefKind = normalizeOptionalRefKind(rawRequest == null ? null : rawRequest.refKind());
        String requestedRefName = normalizeOptionalString(rawRequest == null ? null : rawRequest.refName(), "refName", 256);
        String effectiveRefKind = requestedRefKind != null ? requestedRefKind : resource.getSourceRefKind();
        String effectiveRefName = requestedRefName != null
                ? requestedRefName
                : (resource.getSourceRefName() != null
                        ? resource.getSourceRefName()
                        : (resource.getSourceBranch() != null ? resource.getSourceBranch() : resource.getSourceRevisionHint()));
        boolean strict = rawRequest != null && Boolean.TRUE.equals(rawRequest.strict());
        boolean retryFailed = (rawRequest != null && Boolean.TRUE.equals(rawRequest.retryFailed()))
                || resource.getAgentSyncStatus() == AgentSyncStatus.SYNC_FAILED;

        String corpusId = KnowledgeWeaverCorpusIds.corpusIdForSpace(resource.getSpaceId());
        Instant now = Instant.now();

        if (kwClient.isConfigured()) {
            String kwSourceId = resolveOrLookupKwSourceId(resource, corpusId, false);
            JsonNode kwResp;
            String resolvedKwSourceId;
            boolean changed;
            String previousCommitSha = resource.getLastSyncedCommitSha();
            String commitSha;
            String treeSha;
            String branch;
            String tag;
            String jobId = null;
            String jobState = null;

            if (kwSourceId == null) {
                Map<String, Object> registerBody = new LinkedHashMap<>();
                registerBody.put("repo_url", resource.getSourceUri());
                if (effectiveRefKind != null) {
                    registerBody.put("ref_kind", effectiveRefKind);
                }
                if (effectiveRefName != null) {
                    registerBody.put("ref_name", effectiveRefName);
                }
                registerBody.put("kind", "python_repo");
                registerBody.put("corpus_id", corpusId);
                registerBody.put("display_name", safeKwDisplayName(resource.getDisplayName()));
                registerBody.put("is_private", Boolean.TRUE.equals(resource.getSourceIsPrivate()));
                registerBody.put("ingest_immediately", true);
                registerBody.put("idempotency_key", "ks-gh-reg:" + resource.getId() + ":" + UUID.randomUUID());
                registerBody.put("strict", strict);

                kwResp = kwClient.registerGitHubSource(registerBody);
                JsonNode srcNode = kwResp.path("source");
                JsonNode syncNode = kwResp.path("sync");
                JsonNode jobNode = kwResp.path("job");
                resolvedKwSourceId = textOrNull(srcNode, "id");
                changed = syncNode.path("changed").asBoolean(true);
                commitSha = textOrNull(syncNode, "commit_sha");
                treeSha = textOrNull(syncNode, "tree_sha");
                branch = textOrNull(syncNode, "branch");
                tag = textOrNull(syncNode, "tag");
                if (jobNode != null && !jobNode.isMissingNode() && !jobNode.isNull()) {
                    jobId = textOrNull(jobNode, "job_id");
                    jobState = textOrNull(jobNode, "state");
                }
            } else {
                Map<String, Object> refreshBody = new LinkedHashMap<>();
                refreshBody.put("idempotency_key", "ks-gh-ref:" + resource.getId() + ":" + UUID.randomUUID());
                refreshBody.put("corpus_id", corpusId);
                if (effectiveRefKind != null) {
                    refreshBody.put("ref_kind", effectiveRefKind);
                }
                if (effectiveRefName != null) {
                    refreshBody.put("ref_name", effectiveRefName);
                }
                refreshBody.put("strict", strict);
                refreshBody.put("retry_failed", retryFailed);

                kwResp = kwClient.refreshSource(kwSourceId, refreshBody);
                resolvedKwSourceId = textOrNull(kwResp, "source_id") != null
                        ? textOrNull(kwResp, "source_id")
                        : kwSourceId;
                changed = kwResp.path("changed").asBoolean(false);
                String prevFromKw = textOrNull(kwResp, "previous_commit_sha");
                if (prevFromKw != null) {
                    previousCommitSha = prevFromKw;
                }
                commitSha = textOrNull(kwResp, "commit_sha");
                treeSha = textOrNull(kwResp, "tree_sha");
                branch = textOrNull(kwResp, "branch");
                tag = textOrNull(kwResp, "tag");
                JsonNode jobNode = kwResp.path("job");
                if (jobNode != null && !jobNode.isMissingNode() && !jobNode.isNull()) {
                    jobId = textOrNull(jobNode, "job_id");
                    jobState = textOrNull(jobNode, "state");
                }
            }

            if ("failed".equalsIgnoreCase(jobState)) {
                resource.markSyncFailed("KnowledgeWeaver 仓库刷新任务执行失败，请检查仓库地址或访问权限后重试", now);
            } else if ("running".equalsIgnoreCase(jobState) || "queued".equalsIgnoreCase(jobState)) {
                if (jobId == null || jobId.isBlank() || jobId.length() > 128) {
                    throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "KnowledgeWeaver 未返回有效的刷新作业 ID");
                }
                ResourceSyncStage stage = "running".equalsIgnoreCase(jobState)
                        ? ResourceSyncStage.INDEXING
                        : ResourceSyncStage.QUEUED;
                resource.markKwJobPending(jobId, resolvedKwSourceId, commitSha, effectiveRefKind, effectiveRefName, stage, now);
            } else {
                resource.markSynced(resolvedKwSourceId, commitSha, effectiveRefKind, effectiveRefName, now);
            }
            resourceRepository.saveAndFlush(resource);

            auditService.record(
                    actor.userId(),
                    "RESOURCE_GITHUB_REFRESHED",
                    "RESOURCE",
                    resource.getId(),
                    resource.getSpaceId(),
                    Map.of(
                            "knowledgeBaseId", resource.getKnowledgeBaseId().toString(),
                            "changed", changed,
                            "syncStatus", resource.getAgentSyncStatus().name()
                    )
            );

            return new ResourceRefreshResponse(
                    resource.getId(),
                    resource.getExternalSourceId(),
                    resource.getAgentSyncStatus(),
                    changed,
                    previousCommitSha,
                    commitSha,
                    treeSha,
                    branch,
                    tag,
                    jobId,
                    jobState,
                    resource.getLastSyncedAt()
            );
        }

        if (syncOutbox.enabled()) {
            syncOutbox.refreshGit(resource, effectiveRefKind, effectiveRefName, strict, retryFailed);
            resource.markSyncPending(resource.getExternalSourceId(), effectiveRefKind, effectiveRefName, now);
            resourceRepository.saveAndFlush(resource);

            auditService.record(
                    actor.userId(),
                    "RESOURCE_GITHUB_REFRESH_QUEUED",
                    "RESOURCE",
                    resource.getId(),
                    resource.getSpaceId(),
                    Map.of(
                            "knowledgeBaseId", resource.getKnowledgeBaseId().toString(),
                            "syncStatus", resource.getAgentSyncStatus().name()
                    )
            );

            return new ResourceRefreshResponse(
                    resource.getId(),
                    resource.getExternalSourceId(),
                    resource.getAgentSyncStatus(),
                    false,
                    resource.getLastSyncedCommitSha(),
                    resource.getLastSyncedCommitSha(),
                    null,
                    resource.getSourceBranch(),
                    null,
                    null,
                    "queued",
                    resource.getLastSyncedAt()
            );
        }

        throw kwNotConfigured();
    }

    public SourceRevisionListResponse listRevisions(
            ActorPrincipal actor,
            UUID resourceId,
            String branch,
            String commitPrefix,
            String since,
            String until,
            Integer rawOffset,
            Integer rawLimit
    ) {
        ResourceEntity resource = requireInspectableResource(actor, resourceId);
        int limit = rawLimit == null ? 50 : rawLimit;
        if (limit < 1 || limit > 100) {
            throw ApiException.invalidArgument(
                    "limit 必须在 1 到 100 之间",
                    List.of(new ErrorDetail("limit", "OUT_OF_RANGE", "INVALID_LIMIT", "limit 范围为 1..100"))
            );
        }
        int offset = rawOffset == null ? 0 : rawOffset;
        if (offset < 0) {
            throw ApiException.invalidArgument(
                    "offset 不能小于 0",
                    List.of(new ErrorDetail("offset", "OUT_OF_RANGE", "INVALID_OFFSET", "offset 必须 >= 0"))
            );
        }
        String cleanBranch = normalizeOptionalString(branch, "branch", 256);
        String cleanPrefix = normalizeOptionalString(commitPrefix, "commitPrefix", 64);
        String cleanSince = normalizeOptionalString(since, "since", 64);
        String cleanUntil = normalizeOptionalString(until, "until", 64);

        String corpusId = KnowledgeWeaverCorpusIds.corpusIdForSpace(resource.getSpaceId());
        String kwSourceId = requireSyncedKwSourceId(resource, corpusId);
        JsonNode root = kwClient.listSourceRevisions(
                kwSourceId, corpusId, cleanBranch, cleanPrefix, cleanSince, cleanUntil, offset, limit
        );

        return responses.revisions(resource, kwSourceId, root, offset, limit);
    }

    public ResourceVersionDiffResponse diffVersions(
            ActorPrincipal actor,
            UUID resourceId,
            ResourceVersionDiffRequest rawRequest
    ) {
        ResourceEntity resource = requireInspectableResource(actor, resourceId);
        String detailLevel = rawRequest == null || rawRequest.detailLevel() == null || rawRequest.detailLevel().isBlank()
                ? "standard"
                : rawRequest.detailLevel().trim().toLowerCase(Locale.ROOT);
        if (!VALID_DETAIL_LEVELS.contains(detailLevel)) {
            throw ApiException.invalidArgument(
                    "detailLevel 仅支持 summary、standard 或 full",
                    List.of(new ErrorDetail("detailLevel", "INVALID_VALUE", "INVALID_DETAIL_LEVEL", "detailLevel 不合法"))
            );
        }
        String fromRev = normalizeOptionalString(rawRequest == null ? null : rawRequest.fromRevisionId(), "fromRevisionId", 128);
        String toRev = normalizeOptionalString(rawRequest == null ? null : rawRequest.toRevisionId(), "toRevisionId", 128);
        String path = normalizeOptionalString(rawRequest == null ? null : rawRequest.path(), "path", 512);
        boolean includeImpact = rawRequest == null || rawRequest.includeImpact() == null || rawRequest.includeImpact();
        boolean useLlmSummary = rawRequest != null && Boolean.TRUE.equals(rawRequest.useLlmSummary());

        String corpusId = KnowledgeWeaverCorpusIds.corpusIdForSpace(resource.getSpaceId());
        String kwSourceId = requireSyncedKwSourceId(resource, corpusId);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("corpus_id", corpusId);
        body.put("detail_level", detailLevel);
        body.put("include_impact", includeImpact);
        body.put("use_llm_summary", useLlmSummary);
        if (fromRev != null) {
            body.put("from_revision_id", fromRev);
        }
        if (toRev != null) {
            body.put("to_revision_id", toRev);
        }
        if (path != null) {
            body.put("path", path);
        }

        JsonNode root = kwClient.diffSourceVersions(kwSourceId, body);
        return responses.diff(resource.getId(), kwSourceId, resource.getDisplayName(), root);
    }

    public ResourceOutlineResponse getOutline(
            ActorPrincipal actor,
            UUID resourceId,
            String path,
            String revisionId,
            Integer rawMaxDepth,
            Integer rawLimit
    ) {
        ResourceEntity resource = requireInspectableResource(actor, resourceId);
        int maxDepth = rawMaxDepth == null ? 3 : rawMaxDepth;
        int limit = rawLimit == null ? 80 : rawLimit;
        if (maxDepth < 1 || maxDepth > 6) {
            throw ApiException.invalidArgument(
                    "maxDepth 必须在 1 到 6 之间",
                    List.of(new ErrorDetail("maxDepth", "OUT_OF_RANGE", "INVALID_MAX_DEPTH", "maxDepth 范围为 1..6"))
            );
        }
        if (limit < 1 || limit > 200) {
            throw ApiException.invalidArgument(
                    "limit 必须在 1 到 200 之间",
                    List.of(new ErrorDetail("limit", "OUT_OF_RANGE", "INVALID_LIMIT", "limit 范围为 1..200"))
            );
        }
        String cleanPath = normalizeOptionalString(path, "path", 512);
        String cleanRev = normalizeOptionalString(revisionId, "revisionId", 128);

        String corpusId = KnowledgeWeaverCorpusIds.corpusIdForSpace(resource.getSpaceId());
        String kwSourceId = requireSyncedKwSourceId(resource, corpusId);
        JsonNode root = kwClient.getOutline(corpusId, kwSourceId, cleanPath, cleanRev, maxDepth, limit);

        return responses.outline(resource, kwSourceId, root);
    }

    public ResourceContextReadResponse readContext(
            ActorPrincipal actor,
            UUID resourceId,
            ResourceContextReadRequest request
    ) {
        ResourceEntity resource = requireInspectableResource(actor, resourceId);
        if (request == null || request.mode() == null || request.mode().isBlank()) {
            throw ApiException.invalidArgument(
                    "mode 不能为空",
                    List.of(new ErrorDetail("mode", "REQUIRED", "MODE_REQUIRED", "请指定 parent、surrounding 或 range"))
            );
        }
        String mode = request.mode().trim().toLowerCase(Locale.ROOT);
        if (!VALID_CONTEXT_MODES.contains(mode)) {
            throw ApiException.invalidArgument(
                    "mode 仅支持 parent、surrounding 或 range",
                    List.of(new ErrorDetail("mode", "INVALID_VALUE", "INVALID_CONTEXT_MODE", "mode 不合法"))
            );
        }

        String corpusId = KnowledgeWeaverCorpusIds.corpusIdForSpace(resource.getSpaceId());
        String kwSourceId = requireSyncedKwSourceId(resource, corpusId);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("corpus_id", corpusId);
        body.put("source_id", kwSourceId);
        body.put("source_ids", List.of(kwSourceId));
        body.put("mode", mode);
        putIfNonNull(body, "evidence_id", normalizeOptionalString(request.evidenceId(), "evidenceId", 128));
        putIfNonNull(body, "path", normalizeOptionalString(request.path(), "path", 512));
        putIfNonNull(body, "revision_id", normalizeOptionalString(request.revisionId(), "revisionId", 128));
        putIfNonNull(body, "line_start", request.lineStart());
        putIfNonNull(body, "line_end", request.lineEnd());
        putIfNonNull(body, "page_start", request.pageStart());
        putIfNonNull(body, "page_end", request.pageEnd());
        body.put("window", request.window() == null ? 2 : request.window());
        body.put("max_chars", request.maxChars() == null ? 6000 : request.maxChars());

        JsonNode root = kwClient.readContext(body);
        return responses.context(resource, kwSourceId, root, mode);
    }

    public ResourceGrepResponse grepText(
            ActorPrincipal actor,
            UUID resourceId,
            ResourceGrepRequest request
    ) {
        ResourceEntity resource = requireInspectableResource(actor, resourceId);
        if (request == null || request.pattern() == null || request.pattern().isBlank()) {
            throw ApiException.invalidArgument(
                    "pattern 不能为空",
                    List.of(new ErrorDetail("pattern", "REQUIRED", "PATTERN_REQUIRED", "请提供检索模式"))
            );
        }

        String corpusId = KnowledgeWeaverCorpusIds.corpusIdForSpace(resource.getSpaceId());
        String kwSourceId = requireSyncedKwSourceId(resource, corpusId);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("corpus_id", corpusId);
        body.put("source_id", kwSourceId);
        body.put("source_ids", List.of(kwSourceId));
        body.put("pattern", request.pattern());
        body.put("regex", Boolean.TRUE.equals(request.regex()));
        body.put("case_sensitive", request.caseSensitive() == null || request.caseSensitive());
        putIfNonNull(body, "path_glob", normalizeOptionalString(request.pathGlob(), "pathGlob", 256));
        putIfNonNull(body, "revision_id", normalizeOptionalString(request.revisionId(), "revisionId", 128));
        body.put("context_lines", request.contextLines() == null ? 2 : request.contextLines());
        body.put("max_matches", request.maxMatches() == null ? 20 : request.maxMatches());

        JsonNode root = kwClient.grepText(body);
        return responses.grep(resource, kwSourceId, root, request);
    }

    public ResourceCallGraphResponse traceCallGraph(
            ActorPrincipal actor,
            UUID resourceId,
            String symbol,
            String revisionId,
            String rawDirection,
            Integer rawMaxDepth
    ) {
        ResourceEntity resource = requireInspectableResource(actor, resourceId);
        String cleanSymbol = normalizeOptionalString(symbol, "symbol", 500);
        if (cleanSymbol == null) {
            throw ApiException.invalidArgument(
                    "symbol 不能为空",
                    List.of(new ErrorDetail("symbol", "REQUIRED", "SYMBOL_REQUIRED", "请提供函数或方法符号名"))
            );
        }
        String direction = rawDirection == null || rawDirection.isBlank()
                ? "both"
                : rawDirection.trim().toLowerCase(Locale.ROOT);
        if (!VALID_CALL_DIRECTIONS.contains(direction)) {
            throw ApiException.invalidArgument(
                    "direction 仅支持 callers、callees 或 both",
                    List.of(new ErrorDetail("direction", "INVALID_VALUE", "INVALID_DIRECTION", "direction 不合法"))
            );
        }
        int maxDepth = rawMaxDepth == null ? 2 : rawMaxDepth;
        if (maxDepth < 1 || maxDepth > 4) {
            throw ApiException.invalidArgument(
                    "maxDepth 必须在 1 到 4 之间",
                    List.of(new ErrorDetail("maxDepth", "OUT_OF_RANGE", "INVALID_MAX_DEPTH", "maxDepth 范围为 1..4"))
            );
        }
        String cleanRev = normalizeOptionalString(revisionId, "revisionId", 128);

        String corpusId = KnowledgeWeaverCorpusIds.corpusIdForSpace(resource.getSpaceId());
        String kwSourceId = requireSyncedKwSourceId(resource, corpusId);
        JsonNode root = kwClient.traceCallGraph(corpusId, kwSourceId, cleanSymbol, cleanRev, direction, maxDepth);

        return responses.callGraph(resource, kwSourceId, root, cleanSymbol, direction, maxDepth);
    }

    private ResourceEntity requireInspectableResource(ActorPrincipal actor, UUID resourceId) {
        ResourceEntity resource = resourceService.requireReadableResourceEntity(resourceId, actor.userId());
        if (resource.getStatus() == ResourceStatus.DELETED) {
            throw ApiException.invalidState(
                    "当前资源处于已删除状态，禁止查看版本或代码分析",
                    List.of(new ErrorDetail("status", "RESOURCE_DELETED", "IMMUTABLE_DELETED_RESOURCE", "已逻辑删除的资源不可查看"))
            );
        }
        if (resource.getType() == ResourceType.WEB_PAGE && !resource.isImportedWebPage()) {
            throw ApiException.invalidState(
                    "仅保存链接的网页未导入正文，不支持 KnowledgeWeaver 版本或结构分析",
                    List.of(new ErrorDetail("type", "UNSUPPORTED_RESOURCE_TYPE", "WEB_PAGE_NOT_INDEXED", "仅 FILE、GIT_REPOSITORY 与已导入正文的 WEB_PAGE 支持该分析能力"))
            );
        }
        if (!kwClient.isConfigured()) {
            throw kwNotConfigured();
        }
        return resource;
    }

    private String requireSyncedKwSourceId(ResourceEntity resource, String corpusId) {
        String resolved = resolveOrLookupKwSourceId(resource, corpusId, true);
        if (resolved == null) {
            throw ApiException.notFound("该资源尚未同步至 KnowledgeWeaver，请先等待同步完成或触发刷新");
        }
        return resolved;
    }

    private String resolveOrLookupKwSourceId(ResourceEntity resource, String corpusId, boolean persistWhenFound) {
        if (resource.getExternalSourceId() != null && !resource.getExternalSourceId().isBlank()) {
            return resource.getExternalSourceId();
        }
        String originFilter = resource.getType() == ResourceType.GIT_REPOSITORY ? "github" : null;
        List<JsonNode> kwSources;
        try {
            kwSources = kwClient.listSources(corpusId, originFilter);
        } catch (ApiException ex) {
            if (ex.errorCode() == ErrorCode.NOT_FOUND) {
                return null;
            }
            throw ex;
        }
        String targetUrl = normalizeRepoUrl(resource.getSourceUri());
        for (JsonNode src : kwSources) {
            String candidateId = textOrNull(src, "id");
            if (candidateId == null) {
                continue;
            }
            if (resource.getType() == ResourceType.GIT_REPOSITORY) {
                String kwRepoUrl = normalizeRepoUrl(textOrNull(src.path("github"), "repo_url"));
                if (targetUrl != null && targetUrl.equals(kwRepoUrl)) {
                    if (persistWhenFound) {
                        resourceSyncStateService.persistResolvedExternalSourceId(resource.getId(), resource.getSpaceId(), candidateId);
                    }
                    return candidateId;
                }
            } else if (resource.getDisplayName() != null
                    && resource.getDisplayName().equals(textOrNull(src, "display_name"))) {
                if (persistWhenFound) {
                    resourceSyncStateService.persistResolvedExternalSourceId(resource.getId(), resource.getSpaceId(), candidateId);
                }
                return candidateId;
            }
        }
        return null;
    }

    private static String normalizeRepoUrl(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        while (clean.endsWith("/")) {
            clean = clean.substring(0, clean.length() - 1);
        }
        if (clean.endsWith(".git")) {
            clean = clean.substring(0, clean.length() - 4);
        }
        return clean;
    }

    private String normalizeOptionalRefKind(String raw) {
        String token = normalizeOptionalString(raw, "refKind", 32);
        if (token == null) {
            return null;
        }
        String normalized = token.toLowerCase(Locale.ROOT);
        if (!VALID_REF_KINDS.contains(normalized)) {
            throw ApiException.invalidArgument(
                    "refKind 仅支持 branch、tag 或 commit",
                    List.of(new ErrorDetail("refKind", "INVALID_VALUE", "INVALID_REF_KIND", "引用类型必须为 branch、tag 或 commit"))
            );
        }
        return normalized;
    }

    private String normalizeOptionalString(String raw, String fieldName, int maxLength) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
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

    private static ApiException kwNotConfigured() {
        return new ApiException(
                ErrorCode.DEPENDENCY_UNAVAILABLE,
                "当前未配置 KnowledgeWeaver 服务，无法执行版本分析或仓库刷新",
                List.of(new ErrorDetail("knowledgeweaver", "NOT_CONFIGURED", "KW_API_NOT_CONFIGURED", "请先配置 KNOWSPHERE_KW_API_URL 并启用 KnowledgeWeaver 服务"))
        );
    }

    private static void putIfNonNull(Map<String, Object> map, String key, Object value) {
        if (value != null) {
            map.put(key, value);
        }
    }

    private static String safeKwDisplayName(String raw) {
        String clipped = truncate(raw, 120).trim();
        while (clipped.endsWith("/") || clipped.endsWith("\\")) {
            clipped = clipped.substring(0, clipped.length() - 1).trim();
        }
        return clipped;
    }

    private static String truncate(String raw, int maxLen) {
        if (raw == null) {
            return "";
        }
        return raw.length() <= maxLen ? raw : raw.substring(0, maxLen);
    }
}
