package com.knowsphere.agent;

import com.knowsphere.resource.ResourceEntity;
import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceStatus;
import com.knowsphere.resource.ResourceType;
import com.knowsphere.resource.ResourceVersionEntity;
import com.knowsphere.resource.ResourceVersionRepository;
import com.knowsphere.task.ExecutionMode;
import com.knowsphere.task.ReferenceType;
import com.knowsphere.task.ResultReferenceDraft;
import com.knowsphere.task.ResultStatusDetail;
import com.knowsphere.task.ResultType;
import com.knowsphere.task.TaskEntity;
import com.knowsphere.task.TaskKnowledgeBaseEntity;
import com.knowsphere.task.TaskKnowledgeBaseRepository;
import com.knowsphere.task.TaskLifecycleService;
import com.knowsphere.task.TaskOperation;
import com.knowsphere.task.TaskRepository;
import com.knowsphere.task.TaskResultDraft;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Sort;

/**
 * Explicit mock AgentPort implementation for KnowSphere local/test and B09 platform MVP verification.
 * All tasks and results produced by FakeAgentPort are explicitly tagged with:
 * - executionMode = FAKE_AGENT_MOCK
 * - isMockResult = true
 * - agentContractVersion = "NONE/TBD"
 * - resultType = MOCK_PLACEHOLDER
 * - statusDetail = MOCK_RESULT
 */
public class FakeAgentPort implements AgentPort {

    private static final Logger log = LoggerFactory.getLogger(FakeAgentPort.class);
    public static final String CONTRACT_VERSION_TBD = "NONE/TBD";

    private final AgentProperties properties;
    private final TaskRepository taskRepository;
    private final TaskKnowledgeBaseRepository taskKnowledgeBaseRepository;
    private final ResourceRepository resourceRepository;
    private final ResourceVersionRepository resourceVersionRepository;
    private final TaskLifecycleService taskLifecycleService;

    public FakeAgentPort(
            AgentProperties properties,
            TaskRepository taskRepository,
            TaskKnowledgeBaseRepository taskKnowledgeBaseRepository,
            ResourceRepository resourceRepository,
            ResourceVersionRepository resourceVersionRepository,
            TaskLifecycleService taskLifecycleService
    ) {
        this.properties = properties;
        this.taskRepository = taskRepository;
        this.taskKnowledgeBaseRepository = taskKnowledgeBaseRepository;
        this.resourceRepository = resourceRepository;
        this.resourceVersionRepository = resourceVersionRepository;
        this.taskLifecycleService = taskLifecycleService;
    }

    @Override
    public ExecutionMode executionMode() {
        return ExecutionMode.FAKE_AGENT_MOCK;
    }

    @Override
    public boolean isMockMode() {
        return true;
    }

    @Override
    public String agentContractVersion() {
        return CONTRACT_VERSION_TBD;
    }

    @Override
    public void onTaskQueued(UUID taskId, UUID outboxMessageId) {
        if (properties.isAutoSimulateOnCreate()) {
            CompletableFuture.runAsync(() -> {
                try {
                    simulateFullSuccessLifecycle(taskId, outboxMessageId);
                } catch (RuntimeException ex) {
                    log.error("FakeAgentPort auto-simulation failed for taskId={}", taskId, ex);
                }
            });
        }
    }

    public void simulateBrokerDispatchOnly(UUID taskId, UUID outboxMessageId) {
        taskLifecycleService.recordBrokerPublishConfirmation(
                taskId,
                outboxMessageId,
                "fake-broker-confirm-" + taskId,
                Instant.now()
        );
    }

    public void simulateRunningAndProgress(UUID taskId) {
        taskLifecycleService.recordAgentRunning(
                taskId,
                "fake-agent-running-" + taskId,
                Instant.now()
        );
        taskLifecycleService.recordTaskProgress(
                taskId,
                "fake-agent-progress-" + taskId,
                null,
                null,
                "处理中（未确认量化进度前 percent 保持 null）",
                Instant.now()
        );
    }

    public void simulateSuccessCompletion(UUID taskId) {
        TaskEntity task = taskRepository.findById(taskId)
                .orElseThrow(() -> new IllegalArgumentException("Task not found: " + taskId));
        TaskResultDraft draft = buildDeterministicMockResult(task);
        taskLifecycleService.recordTaskCompleted(
                taskId,
                "fake-agent-completed-" + taskId,
                draft,
                Instant.now()
        );
    }

    public void simulateFullSuccessLifecycle(UUID taskId, UUID outboxMessageId) {
        simulateBrokerDispatchOnly(taskId, outboxMessageId);
        simulateRunningAndProgress(taskId);
        simulateSuccessCompletion(taskId);
    }

    public void simulateFailureLifecycle(
            UUID taskId,
            UUID outboxMessageId,
            String errorCode,
            String errorMessage,
            boolean retryable
    ) {
        simulateBrokerDispatchOnly(taskId, outboxMessageId);
        taskLifecycleService.recordTaskFailed(
                taskId,
                "fake-agent-failed-" + taskId,
                errorCode != null ? errorCode : "DEPENDENCY_UNAVAILABLE",
                errorMessage != null ? errorMessage : "模拟执行失败：下游推理依赖暂不可用，请稍后重试或重新提交。",
                retryable,
                Instant.now()
        );
    }

    public TaskResultDraft buildDeterministicMockResult(TaskEntity task) {
        UUID resultId = UUID.randomUUID();
        String title = task.getOperation() == TaskOperation.INVESTIGATION
                ? "调查结果展示投影（模拟模式）"
                : "问答结果展示投影（模拟模式）";
        String summary = "[FakeAgentPort 模拟输出] 基于所选知识库占位摘要：多份材料预计核心赛道保持两位数增长，具体证据解析需等待 KnowledgeWeaver 契约冻结并接入 B08 后生成。";
        List<String> unansweredItems = List.of(
                "真实跨文档数值交叉验证待 KnowledgeWeaver 外部契约冻结后启用"
        );

        List<ResultReferenceDraft> references = new ArrayList<>();
        List<TaskKnowledgeBaseEntity> taskKbs =
                taskKnowledgeBaseRepository.findByTaskIdOrderByOrdinalAsc(task.getId());

        for (TaskKnowledgeBaseEntity tkb : taskKbs) {
            List<ResourceEntity> resources = resourceRepository.findAll(
                    Sort.by(Sort.Direction.ASC, "createdAt", "id")
            ).stream()
                    .filter(r -> r.getKnowledgeBaseId().equals(tkb.getKnowledgeBaseId()))
                    .filter(r -> r.getStatus() != ResourceStatus.DELETED)
                    .limit(2)
                    .toList();

            for (ResourceEntity res : resources) {
                if (res.getType() == ResourceType.FILE) {
                    UUID versionId = res.getLatestVersionId();
                    int verNo = 1;
                    if (versionId != null) {
                        verNo = resourceVersionRepository.findById(versionId)
                                .map(ResourceVersionEntity::getVersionNo)
                                .orElse(1);
                    }
                    references.add(new ResultReferenceDraft(
                            UUID.randomUUID(),
                            ReferenceType.EVIDENCE_SUMMARY,
                            res.getKnowledgeBaseId(),
                            res.getId(),
                            versionId,
                            res.getDisplayName() + "（第 " + verNo + " 版）",
                            "占位证据摘要：受平台空间权限保护，访问前须复核 spaceId 成员权限。",
                            "第 1 页（占位位置提示）",
                            "ref:mock:ev:01",
                            true
                    ));
                } else {
                    references.add(new ResultReferenceDraft(
                            UUID.randomUUID(),
                            ReferenceType.RESOURCE_LINK,
                            res.getKnowledgeBaseId(),
                            res.getId(),
                            null,
                            res.getDisplayName() + "（公开网页登记）",
                            null,
                            null,
                            null,
                            true
                    ));
                }
            }
        }

        if (references.isEmpty() && !taskKbs.isEmpty()) {
            UUID firstKbId = taskKbs.get(0).getKnowledgeBaseId();
            references.add(new ResultReferenceDraft(
                    UUID.randomUUID(),
                    ReferenceType.OPAQUE_EXTERNAL_REF,
                    firstKbId,
                    null,
                    null,
                    "知识库受控占位引用",
                    "占位证据摘要：受平台空间权限保护，访问前须复核 spaceId 成员权限。",
                    null,
                    "ref:mock:kb:" + firstKbId,
                    true
            ));
        }

        return new TaskResultDraft(
                resultId,
                ResultType.MOCK_PLACEHOLDER,
                title,
                summary,
                ResultStatusDetail.MOCK_RESULT,
                unansweredItems,
                references,
                "proj_mock_" + resultId,
                ExecutionMode.FAKE_AGENT_MOCK,
                true,
                CONTRACT_VERSION_TBD,
                Instant.now()
        );
    }
}
