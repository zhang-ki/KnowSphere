package com.knowsphere.task;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.knowsphere.resource.ResourceEntity;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.space.MembershipStatus;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

@Repository
public class TaskQueryRepository {

    private static final TypeReference<List<UUID>> UUID_LIST_TYPE = new TypeReference<>() {};
    private static final TypeReference<List<String>> STRING_LIST_TYPE = new TypeReference<>() {};

    private final EntityManager entityManager;
    private final TaskResultRepository taskResultRepository;
    private final ResultReferenceRepository resultReferenceRepository;
    private final TaskResultStore resultStore;
    private final ObjectMapper objectMapper;

    public TaskQueryRepository(
            EntityManager entityManager,
            TaskResultRepository taskResultRepository,
            ResultReferenceRepository resultReferenceRepository,
            TaskResultStore resultStore,
            ObjectMapper objectMapper
    ) {
        this.entityManager = entityManager;
        this.taskResultRepository = taskResultRepository;
        this.resultReferenceRepository = resultReferenceRepository;
        this.resultStore = resultStore;
        this.objectMapper = objectMapper;
    }

    public PageResponse<TaskResponse> findAccessibleTasks(
            UUID userId,
            UUID spaceId,
            UUID sessionId,
            UUID knowledgeBaseId,
            TaskOperation operation,
            TaskStatus status,
            Pageable pageable
    ) {
        StringBuilder where = new StringBuilder("""
                FROM TaskEntity t, SpaceMemberEntity sm
                WHERE sm.spaceId = t.spaceId
                  AND sm.userId = :userId
                  AND sm.status = :activeStatus
                """);
        if (spaceId != null) {
            where.append(" AND t.spaceId = :spaceId");
        }
        if (sessionId != null) {
            where.append(" AND t.sessionId = :sessionId");
        }
        if (knowledgeBaseId != null) {
            where.append(" AND EXISTS (SELECT 1 FROM TaskKnowledgeBaseEntity tkb WHERE tkb.taskId = t.id AND tkb.knowledgeBaseId = :knowledgeBaseId)");
        }
        if (operation != null) {
            where.append(" AND t.operation = :operation");
        }
        if (status != null) {
            where.append(" AND t.status = :status");
        }

        String selectJpql = "SELECT t " + where + " ORDER BY t.createdAt DESC, t.id ASC";
        String countJpql = "SELECT COUNT(t.id) " + where;

        TypedQuery<TaskEntity> selectQuery = entityManager.createQuery(selectJpql, TaskEntity.class);
        TypedQuery<Long> countQuery = entityManager.createQuery(countJpql, Long.class);

        bindCommonParams(selectQuery, userId, spaceId, sessionId, knowledgeBaseId, operation, status);
        bindCommonParams(countQuery, userId, spaceId, sessionId, knowledgeBaseId, operation, status);

        selectQuery.setFirstResult((int) pageable.getOffset());
        selectQuery.setMaxResults(pageable.getPageSize());

        List<TaskEntity> entities = selectQuery.getResultList();
        long total = countQuery.getSingleResult();

        List<TaskResponse> items = mapToResponses(entities);
        return new PageResponse<>(items, pageable.getPageNumber() + 1, pageable.getPageSize(), total);
    }

    public TaskResponse toTaskResponse(TaskEntity task) {
        TaskResultEntity resultEntity = taskResultRepository.findByTaskId(task.getId()).orElse(null);
        List<ResultReferenceEntity> refs = resultEntity == null
                ? List.of()
                : resultReferenceRepository.findByTaskIdOrderByOrdinalAsc(task.getId());
        return buildTaskResponse(task, resultEntity, refs, resultStore.referenceResources(refs));
    }

    private List<TaskResponse> mapToResponses(List<TaskEntity> entities) {
        if (entities.isEmpty()) {
            return List.of();
        }
        List<UUID> taskIds = entities.stream().map(TaskEntity::getId).toList();
        Map<UUID, TaskResultEntity> resultsByTask = new HashMap<>();
        for (TaskResultEntity r : taskResultRepository.findByTaskIdIn(taskIds)) {
            resultsByTask.put(r.getTaskId(), r);
        }
        Map<UUID, List<ResultReferenceEntity>> refsByTask = new HashMap<>();
        var refs = resultReferenceRepository.findByTaskIdInOrderByTaskIdAscOrdinalAsc(taskIds);
        var resources = resultStore.referenceResources(refs);
        for (ResultReferenceEntity ref : refs) {
            refsByTask.computeIfAbsent(ref.getTaskId(), k -> new ArrayList<>()).add(ref);
        }

        List<TaskResponse> responses = new ArrayList<>(entities.size());
        for (TaskEntity task : entities) {
            responses.add(buildTaskResponse(
                    task,
                    resultsByTask.get(task.getId()),
                    refsByTask.getOrDefault(task.getId(), List.of()), resources
            ));
        }
        return responses;
    }

    private TaskResponse buildTaskResponse(
            TaskEntity task,
            TaskResultEntity resultEntity,
            List<ResultReferenceEntity> refs,
            Map<UUID, ResourceEntity> resources
    ) {
        List<UUID> kbIds = readUuidList(task.getKnowledgeBaseIdsJson());
        List<String> focusHints = readStringList(task.getInputFocusHintsJson());
        TaskInput input = new TaskInput(
                task.getInputQuestion(),
                focusHints.isEmpty() ? null : focusHints
        );
        TaskResultProjection resultProjection = resultStore.loadResultProjection(resultEntity, refs, resources);
        TaskErrorSummary errorSummary = task.getErrorCode() == null
                ? null
                : new TaskErrorSummary(
                        task.getErrorCode(),
                        task.getErrorMessage(),
                        Boolean.TRUE.equals(task.getErrorRetryable()),
                        task.getErrorOccurredAt()
                );

        return new TaskResponse(
                task.getId(),
                task.getSpaceId(),
                task.getSessionId(),
                task.getSubmittedBy(),
                task.getOperation(),
                kbIds,
                input,
                task.getStatus(),
                task.getExecutionMode(),
                task.getCorrelationId(),
                TaskLinks.forTask(task.getId()),
                resultProjection,
                errorSummary,
                task.getCreatedAt(),
                task.getUpdatedAt(),
                task.getFinishedAt()
        );
    }

    private List<UUID> readUuidList(String json) {
        try {
            return objectMapper.readValue(json, UUID_LIST_TYPE);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to deserialize task knowledgeBaseIds", ex);
        }
    }

    private List<String> readStringList(String json) {
        try {
            return objectMapper.readValue(json, STRING_LIST_TYPE);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to deserialize task focusHints", ex);
        }
    }

    private void bindCommonParams(
            TypedQuery<?> query,
            UUID userId,
            UUID spaceId,
            UUID sessionId,
            UUID knowledgeBaseId,
            TaskOperation operation,
            TaskStatus status
    ) {
        query.setParameter("userId", userId);
        query.setParameter("activeStatus", MembershipStatus.ACTIVE);
        if (spaceId != null) {
            query.setParameter("spaceId", spaceId);
        }
        if (sessionId != null) {
            query.setParameter("sessionId", sessionId);
        }
        if (knowledgeBaseId != null) {
            query.setParameter("knowledgeBaseId", knowledgeBaseId);
        }
        if (operation != null) {
            query.setParameter("operation", operation);
        }
        if (status != null) {
            query.setParameter("status", status);
        }
    }
}
