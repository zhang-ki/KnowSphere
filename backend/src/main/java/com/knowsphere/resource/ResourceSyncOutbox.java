package com.knowsphere.resource;

import com.knowsphere.agent.AgentPort;
import com.knowsphere.messaging.OutboxRelayService;
import com.knowsphere.outbox.OutboxService;
import com.knowsphere.task.ExecutionMode;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Records resource commands in the caller's transaction and wakes the relay after commit. */
@Component
public class ResourceSyncOutbox {
    private final OutboxService outboxService;
    private final OutboxRelayService outboxRelayService;
    private final AgentPort agentPort;

    public ResourceSyncOutbox(
            ObjectProvider<OutboxService> outbox,
            ObjectProvider<OutboxRelayService> relay,
            ObjectProvider<AgentPort> agent
    ) {
        this.outboxService = outbox.getIfAvailable();
        this.outboxRelayService = relay.getIfAvailable();
        this.agentPort = agent.getIfAvailable();
    }

    public boolean enabled() {
        return outboxService != null && agentPort != null
                && agentPort.executionMode() == ExecutionMode.KNOWLEDGEWEAVER;
    }

    void upload(ResourceEntity resource, ResourceVersionEntity version) {
        if (!enabled()) {
            return;
        }
        String contentPath = "/api/v1/internal/spaces/" + resource.getSpaceId()
                + "/resources/" + resource.getId() + "/versions/" + version.getId() + "/content";
        Map<String, Object> payload = basePayload(resource);
        if (resource.isImportedWebPage()) {
            payload.put("resourceType", ResourceType.WEB_PAGE.name());
        }
        payload.put("versionId", version.getId().toString());
        payload.put("versionNo", version.getVersionNo());
        payload.put("fileName", version.getFileName());
        payload.put("mediaType", version.getMediaType());
        payload.put("sizeBytes", version.getSizeBytes());
        payload.put("checksumSha256", version.getChecksumSha256());
        enqueue(resource, "RESOURCE_UPLOADED", version.getId(), contentPath, payload);
    }

    void registerGit(ResourceEntity resource) {
        String kind = resource.getSourceRefKind();
        String name = resource.getSourceRefName();
        if (kind == null && resource.getSourceBranch() != null) {
            kind = "branch";
        }
        if (name == null) {
            name = resource.getSourceBranch() != null ? resource.getSourceBranch() : resource.getSourceRevisionHint();
        }
        Map<String, Object> payload = gitPayload(resource, kind, name);
        payload.put("kind", "python_repo");
        enqueue(resource, "GIT_REPOSITORY_SYNC", UUID.randomUUID(), "", payload);
    }

    public void refreshGit(ResourceEntity resource, String kind, String name, boolean strict, boolean retryFailed) {
        Map<String, Object> payload = gitPayload(resource, kind, name);
        if (resource.getExternalSourceId() != null) {
            payload.put("kwSourceId", resource.getExternalSourceId());
        }
        payload.put("strict", strict);
        payload.put("retryFailed", retryFailed);
        enqueue(resource, "GIT_REPOSITORY_REFRESH", UUID.randomUUID(), "", payload);
    }

    void delete(ResourceEntity resource) {
        if (!enabled() || (!resource.hasVersionedContent() && resource.getType() != ResourceType.GIT_REPOSITORY)) {
            return;
        }
        Map<String, Object> payload = basePayload(resource);
        if (resource.getExternalSourceId() != null && !resource.getExternalSourceId().isBlank()) {
            payload.put("kwSourceId", resource.getExternalSourceId());
        }
        enqueue(resource, "RESOURCE_DELETED", UUID.randomUUID(), "", payload);
    }

    private static Map<String, Object> basePayload(ResourceEntity resource) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("resourceId", resource.getId().toString());
        payload.put("knowledgeBaseId", resource.getKnowledgeBaseId().toString());
        payload.put("spaceId", resource.getSpaceId().toString());
        payload.put("displayName", resource.getDisplayName());
        return payload;
    }

    private static Map<String, Object> gitPayload(ResourceEntity resource, String kind, String name) {
        Map<String, Object> payload = basePayload(resource);
        payload.put("repoUrl", resource.getSourceUri());
        payload.put("isPrivate", Boolean.TRUE.equals(resource.getSourceIsPrivate()));
        if (kind != null) {
            payload.put("refKind", kind);
        }
        if (name != null) {
            payload.put("refName", name);
        }
        return payload;
    }

    private void enqueue(ResourceEntity resource, String type, UUID correlationId, String ref, Map<String, Object> payload) {
        outboxService.enqueueInTransaction(
                "RESOURCE", resource.getId(), resource.getSpaceId(), type, correlationId, ref, payload);
        triggerOutboxRelayAfterCommit();
    }

    private void triggerOutboxRelayAfterCommit() {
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
}
