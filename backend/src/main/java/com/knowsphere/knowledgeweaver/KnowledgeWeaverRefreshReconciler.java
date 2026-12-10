package com.knowsphere.knowledgeweaver;

import com.knowsphere.resource.ResourceRepository;
import com.knowsphere.resource.ResourceSyncStage;
import com.knowsphere.resource.ResourceSyncStateService;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import org.springframework.stereotype.Service;

@Service
public class KnowledgeWeaverRefreshReconciler {
    private final KnowledgeWeaverClient client;
    private final ResourceRepository repository;
    private final ResourceSyncStateService syncState;

    public KnowledgeWeaverRefreshReconciler(
            KnowledgeWeaverClient client, ResourceRepository repository, ResourceSyncStateService syncState
    ) {
        this.client = client;
        this.repository = repository;
        this.syncState = syncState;
    }

    public void reconcile() {
        if (!client.isConfigured()) {
            return;
        }
        for (ResourceRepository.PendingKwSync pending : repository.findByPendingKwJobIdIsNotNull()) {
            String jobId = pending.getPendingKwJobId();
            String corpusId = pending.getSpaceId() != null ? pending.getSpaceId().toString() : null;
            String state;
            try {
                state = client.getJob(jobId, corpusId).path("state").asText();
            } catch (ApiException ex) {
                if (ex.errorCode() == ErrorCode.NOT_FOUND) {
                    syncState.completeKwJob(pending.getId(), jobId, false);
                }
                continue;
            }
            if ("succeeded".equals(state) || "failed".equals(state)) {
                syncState.completeKwJob(pending.getId(), jobId, "succeeded".equals(state));
            } else if ("running".equals(state)) {
                syncState.updateKwJobStage(pending.getId(), jobId, ResourceSyncStage.INDEXING);
            } else if ("queued".equals(state)) {
                syncState.updateKwJobStage(pending.getId(), jobId, ResourceSyncStage.QUEUED);
            }
        }
    }
}
