package com.knowsphere.task;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.knowledgebase.KnowledgeBaseRepository;
import com.knowsphere.resource.ResourceEntity;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceVersionEntity;
import com.knowsphere.resource.ResourceVersionRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
class TaskResultStore {
    private static final TypeReference<List<String>> STRING_LIST_TYPE = new TypeReference<>() {};
    private static final TypeReference<List<UUID>> UUID_LIST_TYPE = new TypeReference<>() {};
    private static final TypeReference<List<ToolTraceItem>> TOOL_TRACE_LIST_TYPE = new TypeReference<>() {};
    private static final int MAX_TOOL_TRACES_JSON_LENGTH = 60_000;
    private static final int MAX_INTENT_TRACE_JSON_LENGTH = 15_000;
    private final TaskResultRepository taskResultRepository;
    private final ResultReferenceRepository resultReferenceRepository;
    private final KnowledgeBaseRepository knowledgeBaseRepository;
    private final ResourceRepository resourceRepository;
    private final ResourceVersionRepository resourceVersionRepository;
    private final ObjectMapper objectMapper;

    TaskResultStore(
            TaskResultRepository taskResultRepository,
            ResultReferenceRepository resultReferenceRepository,
            KnowledgeBaseRepository knowledgeBaseRepository,
            ResourceRepository resourceRepository,
            ResourceVersionRepository resourceVersionRepository,
            ObjectMapper objectMapper
    ) {
        this.taskResultRepository = taskResultRepository;
        this.resultReferenceRepository = resultReferenceRepository;
        this.knowledgeBaseRepository = knowledgeBaseRepository;
        this.resourceRepository = resourceRepository;
        this.resourceVersionRepository = resourceVersionRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public TaskResultProjection persistResultProjection(
            TaskEntity task,
            TaskResultDraft draft,
            Instant defaultTime
    ) {
        UUID resultId = draft.id() != null ? draft.id() : UUID.randomUUID();
        Instant resultTime = draft.createdAt() != null ? draft.createdAt() : defaultTime;
        List<String> unanswered = draft.unansweredItems() == null ? List.of() : List.copyOf(draft.unansweredItems());
        String unansweredJson = TaskJson.write(objectMapper, unanswered);
        List<ToolTraceItem> toolTraces = draft.toolTraces() == null ? null : List.copyOf(draft.toolTraces());
        String toolTracesJson = serializeToolTracesSafely(toolTraces);
        IntentTraceItem intentTrace = sanitizeIntentTrace(draft.intentTrace());
        String intentTraceJson = serializeIntentTraceSafely(intentTrace);
        ExecutionMode effectiveExecutionMode = draft.executionMode() != null
                ? draft.executionMode()
                : task.getExecutionMode();
        String storageRef = draft.storageRef() != null
                ? draft.storageRef()
                : (draft.isMockResult() || effectiveExecutionMode == ExecutionMode.FAKE_AGENT_MOCK
                        ? "proj_mock_" + resultId
                        : null);

        TaskResultEntity resultEntity = new TaskResultEntity(
                resultId,
                task.getId(),
                task.getSpaceId(),
                draft.resultType(),
                draft.title(),
                draft.summary(),
                draft.statusDetail(),
                unansweredJson,
                storageRef,
                effectiveExecutionMode,
                draft.isMockResult(),
                draft.agentContractVersion() != null ? draft.agentContractVersion() : "NONE/TBD",
                resultTime,
                toolTracesJson,
                intentTraceJson
        );
        taskResultRepository.saveAndFlush(resultEntity);

        Set<UUID> allowedKbIds = parseTaskKnowledgeBaseIds(task);
        List<ResultReferenceItem> refItems = new ArrayList<>();
        List<ResultReferenceDraft> refDrafts = draft.references() == null ? List.of() : draft.references();
        int ordinal = 0;
        for (ResultReferenceDraft refDraft : refDrafts) {
            ResourceEntity resource = validateReferenceInScope(task.getSpaceId(), allowedKbIds, refDraft);
            UUID refId = refDraft.id() != null ? refDraft.id() : UUID.randomUUID();
            ResultReferenceEntity refEntity = new ResultReferenceEntity(
                    refId,
                    resultId,
                    task.getId(),
                    task.getSpaceId(),
                    ordinal++,
                    refDraft.referenceType(),
                    refDraft.knowledgeBaseId(),
                    refDraft.resourceId(),
                    refDraft.resourceVersionId(),
                    refDraft.displayLabel(),
                    refDraft.excerptSummary(),
                    refDraft.locatorHint(),
                    refDraft.opaqueRef(),
                    true,
                    refDraft.isHistorical(),
                    truncateOptional(refDraft.sourceRevisionId(), 128),
                    truncateOptional(refDraft.commitSha(), 64),
                    resultTime
            );
            resultReferenceRepository.saveAndFlush(refEntity);
            refItems.add(referenceItem(refEntity, resource));
        }

        return new TaskResultProjection(
                resultId,
                resultEntity.getResultType(),
                resultEntity.getTitle(),
                resultEntity.getSummary(),
                resultEntity.getStatusDetail(),
                unanswered,
                refItems,
                resultEntity.getStorageRef(),
                resultEntity.getCreatedAt(),
                toolTraces,
                intentTrace
        );
    }

    private Set<UUID> parseTaskKnowledgeBaseIds(TaskEntity task) {
        String raw = task.getKnowledgeBaseIdsJson();
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        try {
            List<UUID> ids = objectMapper.readValue(raw, UUID_LIST_TYPE);
            return ids == null ? Set.of() : new LinkedHashSet<>(ids);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to deserialize task knowledgeBaseIdsJson", ex);
        }
    }

    private ResourceEntity validateReferenceInScope(
            UUID spaceId,
            Set<UUID> allowedKbIds,
            ResultReferenceDraft refDraft
    ) {
        if (refDraft.knowledgeBaseId() != null) {
            if (!allowedKbIds.isEmpty() && !allowedKbIds.contains(refDraft.knowledgeBaseId())) {
                throw new IllegalArgumentException(
                        "Result reference knowledgeBaseId does not belong to task knowledgeBaseIds");
            }
            knowledgeBaseRepository.findByIdAndSpaceId(refDraft.knowledgeBaseId(), spaceId)
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Result reference knowledgeBaseId does not belong to task spaceId"));
        }
        if (refDraft.resourceId() != null) {
            ResourceEntity res = resourceRepository.findById(refDraft.resourceId())
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Result reference resourceId does not exist"));
            if (!res.getSpaceId().equals(spaceId)) {
                throw new IllegalArgumentException("Result reference resourceId does not belong to task spaceId");
            }
            if (!allowedKbIds.isEmpty() && !allowedKbIds.contains(res.getKnowledgeBaseId())) {
                throw new IllegalArgumentException(
                        "Result reference resourceId does not belong to task knowledgeBaseIds");
            }
            if (refDraft.knowledgeBaseId() != null && !res.getKnowledgeBaseId().equals(refDraft.knowledgeBaseId())) {
                throw new IllegalArgumentException("Result reference resourceId does not belong to knowledgeBaseId");
            }
            if (refDraft.resourceVersionId() != null) {
                ResourceVersionEntity ver = resourceVersionRepository.findById(refDraft.resourceVersionId())
                        .orElseThrow(() -> new IllegalArgumentException("Result reference resourceVersionId does not exist"));
                if (!ver.getResourceId().equals(res.getId())) {
                    throw new IllegalArgumentException("Result reference resourceVersionId does not belong to resourceId");
                }
            }
            return res;
        } else if (refDraft.resourceVersionId() != null) {
            throw new IllegalArgumentException("resourceVersionId cannot be set without resourceId");
        }
        return null;
    }

    // Resolve once per result page. Never rewrite the persisted evidence or its version.
    Map<UUID, ResourceEntity> referenceResources(Collection<ResultReferenceEntity> refs) {
        var ids = refs.stream().map(ResultReferenceEntity::getResourceId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        if (ids.isEmpty()) return Map.of();
        return resourceRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(ResourceEntity::getId, resource -> resource));
    }

    ResultReferenceItem referenceItem(ResultReferenceEntity ref, Map<UUID, ResourceEntity> resources) {
        return referenceItem(ref, ref.getResourceId() == null ? null : resources.get(ref.getResourceId()));
    }

    private ResultReferenceItem referenceItem(ResultReferenceEntity ref, ResourceEntity resource) {
        if (resource == null || !resource.getSpaceId().equals(ref.getSpaceId())
                || !resource.getKnowledgeBaseId().equals(ref.getKnowledgeBaseId())) {
            return ResultReferenceItem.from(ref);
        }
        Boolean historical = ref.getIsHistorical();
        if (ref.getResourceVersionId() != null && resource.getLatestVersionId() != null
                && !ref.getResourceVersionId().equals(resource.getLatestVersionId())) {
            historical = true;
        }
        String label = ref.getLocatorHint() != null && ref.getLocatorHint().startsWith("document.md#")
                ? resource.getDisplayName() : ref.getDisplayLabel();
        return ResultReferenceItem.from(ref, historical, label);
    }

    @Transactional(readOnly = true)
    TaskResultProjection loadResultProjection(TaskResultEntity resultEntity, List<ResultReferenceEntity> refs,
                                              Map<UUID, ResourceEntity> resources) {
        if (resultEntity == null) {
            return null;
        }
        List<String> unanswered;
        try {
            unanswered = objectMapper.readValue(resultEntity.getUnansweredItemsJson(), STRING_LIST_TYPE);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to deserialize unanswered items", ex);
        }
        List<ResultReferenceItem> items = refs == null
                ? List.of()
                : refs.stream().map(ref -> referenceItem(ref, resources)).toList();
        List<ToolTraceItem> toolTraces = deserializeToolTraces(resultEntity.getToolTracesJson());
        IntentTraceItem intentTrace = deserializeIntentTrace(resultEntity.getIntentTraceJson());
        return new TaskResultProjection(
                resultEntity.getId(),
                resultEntity.getResultType(),
                resultEntity.getTitle(),
                resultEntity.getSummary(),
                resultEntity.getStatusDetail(),
                unanswered,
                items,
                resultEntity.getStorageRef(),
                resultEntity.getCreatedAt(),
                toolTraces,
                intentTrace
        );
    }

    private String serializeToolTracesSafely(List<ToolTraceItem> traces) {
        if (traces == null) {
            return null;
        }
        String serialized = TaskJson.write(objectMapper, traces);
        if (serialized.length() <= MAX_TOOL_TRACES_JSON_LENGTH) {
            return serialized;
        }
        List<ToolTraceItem> compacted = traces.stream()
                .map(t -> new ToolTraceItem(
                        t.step(),
                        t.turn(),
                        t.toolName(),
                        null,
                        t.hitCount(),
                        t.offeredEvidenceIds() == null ? null
                                : t.offeredEvidenceIds().stream().limit(20).toList(),
                        t.newEvidenceCount(),
                        t.elapsedMs(),
                        t.errorCode(),
                        t.stopReason()
                ))
                .toList();
        String compactJson = TaskJson.write(objectMapper, compacted);
        return compactJson.length() <= MAX_TOOL_TRACES_JSON_LENGTH ? compactJson : "[]";
    }

    private List<ToolTraceItem> deserializeToolTraces(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(json, TOOL_TRACE_LIST_TYPE);
        } catch (JsonProcessingException ex) {
            return List.of();
        }
    }

    private IntentTraceItem sanitizeIntentTrace(IntentTraceItem item) {
        if (item == null || item.primaryIntent() == null || item.primaryIntent().isBlank()) {
            return null;
        }
        return new IntentTraceItem(
                truncateOptional(item.primaryIntent(), 64),
                truncateList(item.secondaryIntents(), 3, 64),
                truncateList(item.entities(), 12, 120),
                truncateOptional(item.originalQuery(), 500),
                truncateOptional(item.rewrittenQuery(), 500),
                item.requiresContext(),
                item.requiresRetrieval(),
                truncateOptional(item.complexity(), 32),
                truncateOptional(item.executionTier(), 32),
                truncateOptional(item.taskMode(), 32),
                item.bypassRetrieval(),
                item.useConversationMemory(),
                truncateList(item.suggestedTools(), 6, 64),
                truncateList(item.actualTools(), 13, 64),
                item.fallbackTriggered(),
                truncateOptional(item.fallbackReason(), 120),
                item.elapsedMs(),
                item.inputTokens(),
                item.outputTokens(),
                truncateOptional(item.model(), 120),
                item.budget()
        );
    }

    private String serializeIntentTraceSafely(IntentTraceItem intentTrace) {
        if (intentTrace == null) {
            return null;
        }
        String serialized = TaskJson.write(objectMapper, intentTrace);
        if (serialized.length() <= MAX_INTENT_TRACE_JSON_LENGTH) {
            return serialized;
        }
        IntentTraceItem compact = new IntentTraceItem(
                intentTrace.primaryIntent(),
                intentTrace.secondaryIntents(),
                intentTrace.entities(),
                truncateOptional(intentTrace.originalQuery(), 160),
                truncateOptional(intentTrace.rewrittenQuery(), 160),
                intentTrace.requiresContext(),
                intentTrace.requiresRetrieval(),
                intentTrace.complexity(),
                intentTrace.executionTier(),
                intentTrace.taskMode(),
                intentTrace.bypassRetrieval(),
                intentTrace.useConversationMemory(),
                intentTrace.suggestedTools(),
                intentTrace.actualTools(),
                intentTrace.fallbackTriggered(),
                intentTrace.fallbackReason(),
                intentTrace.elapsedMs(),
                intentTrace.inputTokens(),
                intentTrace.outputTokens(),
                intentTrace.model(),
                intentTrace.budget()
        );
        String compactJson = TaskJson.write(objectMapper, compact);
        return compactJson.length() <= MAX_INTENT_TRACE_JSON_LENGTH ? compactJson : null;
    }

    private IntentTraceItem deserializeIntentTrace(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(json, IntentTraceItem.class);
        } catch (JsonProcessingException ex) {
            return null;
        }
    }

    private static List<String> truncateList(List<String> items, int maxItems, int maxLen) {
        if (items == null) {
            return List.of();
        }
        return items.stream()
                .filter(s -> s != null && !s.isBlank())
                .map(s -> truncateOptional(s, maxLen))
                .filter(Objects::nonNull)
                .limit(maxItems)
                .toList();
    }

    private static String truncateOptional(String value, int maxLen) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxLen ? trimmed : trimmed.substring(0, maxLen);
    }
}
