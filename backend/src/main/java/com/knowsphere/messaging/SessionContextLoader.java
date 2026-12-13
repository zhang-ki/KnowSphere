package com.knowsphere.messaging;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceStatus;
import com.knowsphere.session.SessionEntity;
import com.knowsphere.session.SessionRepository;
import com.knowsphere.task.ResultReferenceEntity;
import com.knowsphere.task.ResultReferenceRepository;
import com.knowsphere.task.ResultStatusDetail;
import com.knowsphere.task.TaskEntity;
import com.knowsphere.task.TaskRepository;
import com.knowsphere.task.TaskResultEntity;
import com.knowsphere.task.TaskResultRepository;
import com.knowsphere.task.TaskStatus;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.data.domain.PageRequest;

final class SessionContextLoader {
    private static final Pattern FIRST_TURN = Pattern.compile(
            "(?i)首轮|第一轮|第一个问题|最初的问题|\\bfirst\\s+(?:question|turn|round|message)\\b");
    private static final int MAX_SCAN_TASKS = 40;
    private static final TypeReference<List<UUID>> UUID_LIST_TYPE = new TypeReference<>() {};

    private final ObjectMapper objectMapper;
    private final TaskRepository taskRepository;
    private final TaskResultRepository taskResultRepository;
    private final SessionRepository sessionRepository;
    private final SessionContextSummaryService sessionContextSummaryService;
    private final ResourceRepository resourceRepository;
    private final ResultReferenceRepository resultReferenceRepository;

    SessionContextLoader(
            ObjectMapper objectMapper,
            TaskRepository taskRepository,
            TaskResultRepository taskResultRepository,
            SessionRepository sessionRepository,
            SessionContextSummaryService sessionContextSummaryService,
            ResourceRepository resourceRepository,
            ResultReferenceRepository resultReferenceRepository
    ) {
        this.objectMapper = objectMapper;
        this.taskRepository = taskRepository;
        this.taskResultRepository = taskResultRepository;
        this.sessionRepository = sessionRepository;
        this.sessionContextSummaryService = sessionContextSummaryService;
        this.resourceRepository = resourceRepository;
        this.resultReferenceRepository = resultReferenceRepository;
    }

    record SessionContextResult(
            SessionContextCompactor.ContextWindow window,
            boolean scopeChanged
    ) {
    }

    private Set<UUID> parseKbIdSet(String kbIdsJson) {
        if (kbIdsJson == null || kbIdsJson.isBlank()) {
            return Set.of();
        }
        try {
            List<UUID> list = objectMapper.readValue(kbIdsJson, UUID_LIST_TYPE);
            return list == null ? Set.of() : new LinkedHashSet<>(list);
        } catch (Exception ignored) {
            return Set.of();
        }
    }

    SessionContextResult load(
            TaskEntity currentTask,
            Set<UUID> currentActiveResourceIds
    ) {
        if (taskRepository == null
                || taskResultRepository == null
                || currentTask.getSessionId() == null
                || currentTask.getSpaceId() == null
                || currentTask.getCreatedAt() == null) {
            return new SessionContextResult(
                    new SessionContextCompactor.ContextWindow("", "", List.of(), List.of(), null, 0),
                    false
            );
        }
        SessionEntity session = sessionRepository != null
                ? sessionRepository.findById(currentTask.getSessionId()).orElse(null)
                : null;
        String existingSummary = session != null ? session.getContextSummary() : null;
        Instant existingCoveredUntil = session != null ? session.getSummaryCoveredUntil() : null;
        int existingCoveredTurns = session != null ? session.getSummaryCoveredTurns() : 0;

        List<TaskEntity> recentDesc = taskRepository.findRecentSessionTasksByStatus(
                currentTask.getSpaceId(),
                currentTask.getSessionId(),
                TaskStatus.SUCCEEDED,
                currentTask.getId(),
                currentTask.getCreatedAt(),
                PageRequest.of(0, MAX_SCAN_TASKS)
        );
        if (recentDesc == null || recentDesc.isEmpty()) {
            String clean = SessionContextCompactor.normalizeSummary(existingSummary);
            return new SessionContextResult(
                    new SessionContextCompactor.ContextWindow(
                            clean, clean, List.of(), List.of(), existingCoveredUntil, existingCoveredTurns),
                    !clean.isBlank()
            );
        }
        Set<UUID> currentKbSet = parseKbIdSet(currentTask.getKnowledgeBaseIdsJson());
        boolean scopeChanged = recentDesc.size() >= MAX_SCAN_TASKS
                && existingSummary != null
                && !existingSummary.isBlank();

        List<TaskEntity> chronological = new ArrayList<>(recentDesc);
        Collections.reverse(chronological);
        List<SessionContextCompactor.PriorTurn> validTurns = new ArrayList<>();
        List<UUID> validPriorTaskIds = new ArrayList<>();
        Set<UUID> firstScope = Set.of();
        List<UUID> taskIds = chronological.stream().map(TaskEntity::getId).toList();
        Map<UUID, TaskResultEntity> results = new LinkedHashMap<>();
        for (TaskResultEntity result : taskResultRepository.findByTaskIdIn(taskIds)) {
            results.put(result.getTaskId(), result);
        }
        for (TaskEntity prior : chronological) {
            TaskResultEntity result = results.get(prior.getId());
            if (result != null && result.getStatusDetail() == ResultStatusDetail.INSUFFICIENT) {
                continue;
            }
            Set<UUID> priorKbSet = parseKbIdSet(prior.getKnowledgeBaseIdsJson());
            if (validTurns.isEmpty()) {
                firstScope = priorKbSet;
            }
            if (!scopeChanged && !currentKbSet.isEmpty()) {
                if (priorKbSet.isEmpty() || !currentKbSet.containsAll(priorKbSet)) {
                    scopeChanged = true;
                }
            }
            validPriorTaskIds.add(prior.getId());
            validTurns.add(new SessionContextCompactor.PriorTurn(
                    prior.getCreatedAt(),
                    prior.getInputQuestion(),
                    result != null ? result.getSummary() : ""
            ));
        }

        // Detect resource-level scope narrowing (e.g., archiving or deleting a previously cited
        // resource within the same knowledge base) so KW runs strict memory-stripped verification.
        if (!scopeChanged && currentActiveResourceIds != null) {
            if (resultReferenceRepository != null && !validPriorTaskIds.isEmpty()) {
                List<ResultReferenceEntity> priorRefs =
                        resultReferenceRepository.findByTaskIdInOrderByTaskIdAscOrdinalAsc(validPriorTaskIds);
                if (priorRefs != null) {
                    for (ResultReferenceEntity ref : priorRefs) {
                        if (ref.getResourceId() != null && !currentActiveResourceIds.contains(ref.getResourceId())) {
                            scopeChanged = true;
                            break;
                        }
                    }
                }
            }
            if (!scopeChanged
                    && resourceRepository != null
                    && !currentKbSet.isEmpty()
                    && (existingSummary != null && !existingSummary.isBlank()
                            || resultReferenceRepository == null)) {
                boolean hasInactiveResources = resourceRepository.existsBySpaceIdAndKnowledgeBaseIdInAndStatusIn(
                        currentTask.getSpaceId(),
                        currentKbSet,
                        List.of(ResourceStatus.ARCHIVED, ResourceStatus.DELETED)
                );
                if (hasInactiveResources) {
                    scopeChanged = true;
                }
            }
        }

        SessionContextCompactor.ContextWindow window = SessionContextCompactor.buildWindow(
                validTurns,
                existingSummary,
                existingCoveredUntil,
                existingCoveredTurns
        );

        // Persist deterministic fallback summary immediately in an isolated REQUIRES_NEW transaction
        // when older turns spill out of the verbatim window, so long sessions stay bounded even if KW
        // LLM summarization is offline or skipped.
        if (session != null && !window.turnsToCompress().isEmpty()) {
            Instant now = Instant.now();
            if (sessionContextSummaryService != null) {
                sessionContextSummaryService.persistSummary(
                        session.getId(),
                        window.effectiveSummary(),
                        window.newlyCoveredUntil(),
                        window.totalCoveredTurns(),
                        now
                );
            } else {
                session.updateContextSummary(
                        window.effectiveSummary(),
                        window.newlyCoveredUntil(),
                        window.totalCoveredTurns(),
                        now
                );
                sessionRepository.saveAndFlush(session);
            }
        }
        // A -> B -> A still requires memory-free answer verification. Allow the
        // question as a search hint only while all first-turn sources are active.
        if (recentDesc.size() < MAX_SCAN_TASKS) {
            var anchored = anchorFirstQuestion(window, currentTask.getInputQuestion(), validTurns);
            if (anchored != window && (!scopeChanged || canRecallFirstQuestion(
                    firstScope, currentKbSet, validPriorTaskIds.getFirst(), currentActiveResourceIds))) {
                window = anchored;
            }
        }
        return new SessionContextResult(window, scopeChanged);
    }

    private boolean canRecallFirstQuestion(Set<UUID> firstScope, Set<UUID> currentScope,
            UUID firstTaskId, Set<UUID> activeResources) {
        if (firstScope.isEmpty() || !firstScope.equals(currentScope) || activeResources == null
                || activeResources.isEmpty() || resultReferenceRepository == null) {
            return false;
        }
        var refs = resultReferenceRepository.findByTaskIdOrderByOrdinalAsc(firstTaskId);
        return !refs.isEmpty() && refs.stream().allMatch(ref ->
                ref.getResourceId() != null && activeResources.contains(ref.getResourceId()));
    }

    // A rolling summary can lose turn order. Anchor only the question, never a past
    // answer, and leave both the persisted summary and the compression inputs intact.
    static SessionContextCompactor.ContextWindow anchorFirstQuestion(
            SessionContextCompactor.ContextWindow window,
            String question,
            List<SessionContextCompactor.PriorTurn> turns
    ) {
        if (turns.size() <= SessionContextCompactor.RECENT_WINDOW_TURNS
                || question == null || !FIRST_TURN.matcher(question).find()) {
            return window;
        }
        String first = SessionContextCompactor.truncateTurnText(turns.getFirst().question());
        if (first.isBlank()) {
            return window;
        }
        List<Map<String, String>> messages = new ArrayList<>();
        messages.add(Map.of("role", "user", "content", "[First question / 首轮问题] " + first));
        messages.addAll(window.recentMessages());
        return new SessionContextCompactor.ContextWindow(
                window.persistedSummary(), window.effectiveSummary(), List.copyOf(messages),
                window.turnsToCompress(), window.newlyCoveredUntil(), window.totalCoveredTurns());
    }
}
