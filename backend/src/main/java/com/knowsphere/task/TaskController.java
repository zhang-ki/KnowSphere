package com.knowsphere.task;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.CurrentActorService;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorResponse;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.shared.RequestCorrelation;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/v1")
public class TaskController {

    private final CurrentActorService currentActorService;
    private final TaskService taskService;
    private final ObjectMapper objectMapper;

    public TaskController(
            CurrentActorService currentActorService,
            TaskService taskService,
            ObjectMapper objectMapper
    ) {
        this.currentActorService = currentActorService;
        this.taskService = taskService;
        this.objectMapper = objectMapper;
    }

    @GetMapping("/tasks")
    public PageResponse<TaskResponse> listTasks(
            @RequestParam(name = "spaceId", required = false) UUID spaceId,
            @RequestParam(name = "sessionId", required = false) UUID sessionId,
            @RequestParam(name = "knowledgeBaseId", required = false) UUID knowledgeBaseId,
            @RequestParam(name = "operation", required = false) TaskOperation operation,
            @RequestParam(name = "taskType", required = false) TaskOperation taskType,
            @RequestParam(name = "status", required = false) TaskStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        TaskOperation effectiveOperation = operation != null ? operation : taskType;
        return taskService.listTasks(actor, spaceId, sessionId, knowledgeBaseId, effectiveOperation, status, page, pageSize);
    }

    @PostMapping("/tasks")
    public ResponseEntity<TaskResponse> createTask(
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody CreateTaskRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return taskService.createTask(actor, request, idempotencyKey);
    }

    @GetMapping("/spaces/{spaceId}/tasks")
    public PageResponse<TaskResponse> listSpaceTasks(
            @PathVariable("spaceId") UUID spaceId,
            @RequestParam(name = "sessionId", required = false) UUID sessionId,
            @RequestParam(name = "knowledgeBaseId", required = false) UUID knowledgeBaseId,
            @RequestParam(name = "operation", required = false) TaskOperation operation,
            @RequestParam(name = "taskType", required = false) TaskOperation taskType,
            @RequestParam(name = "status", required = false) TaskStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        TaskOperation effectiveOperation = operation != null ? operation : taskType;
        return taskService.listTasks(actor, spaceId, sessionId, knowledgeBaseId, effectiveOperation, status, page, pageSize);
    }

    @PostMapping("/spaces/{spaceId}/tasks")
    public ResponseEntity<TaskResponse> createSpaceTask(
            @PathVariable("spaceId") UUID spaceId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody CreateTaskRequest request
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return taskService.createTaskForSpace(actor, spaceId, request, idempotencyKey);
    }

    @GetMapping("/sessions/{sessionId}/tasks")
    public PageResponse<TaskResponse> listSessionTasks(
            @PathVariable("sessionId") UUID sessionId,
            @RequestParam(name = "status", required = false) TaskStatus status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return taskService.listSessionTasks(actor, sessionId, status, page, pageSize);
    }

    @GetMapping("/tasks/{taskId}")
    public TaskResponse getTask(@PathVariable("taskId") UUID taskId) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return taskService.getTask(actor, taskId);
    }

    @GetMapping("/tasks/{taskId}/result")
    public TaskResultResponse getTaskResult(@PathVariable("taskId") UUID taskId) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return taskService.getTaskResult(actor, taskId);
    }

    @PostMapping("/tasks/{taskId}/cancel")
    public TaskCancelResponse requestTaskCancel(@PathVariable("taskId") UUID taskId) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return taskService.requestTaskCancel(actor, taskId);
    }

    @GetMapping("/tasks/{taskId}/events")
    public SseEmitter streamTaskEvents(
            @PathVariable("taskId") UUID taskId,
            @RequestHeader(name = "Last-Event-ID", required = false) String lastEventId,
            @RequestParam(name = "afterSeq", required = false) Long afterSeq
    ) {
        ActorPrincipal actor = currentActorService.requireCurrentActor();
        return taskService.streamTaskEvents(actor, taskId, lastEventId, afterSeq);
    }

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<byte[]> handleTaskApiException(ApiException ex) throws Exception {
        ErrorResponse body = ErrorResponse.of(
                ex.errorCode(),
                ex.getMessage(),
                RequestCorrelation.currentRequestId(),
                ex.details()
        );
        byte[] jsonBytes = objectMapper.writeValueAsString(body).getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.status(ex.errorCode().httpStatus())
                .contentType(MediaType.APPLICATION_JSON)
                .body(jsonBytes);
    }
}
