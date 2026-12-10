package com.knowsphere.resource;

import com.knowsphere.inbox.InboxOutcome;
import com.knowsphere.inbox.InboxService;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Transactional persistence boundary for resource sync state updates arriving from
 * KnowledgeWeaver MQ events ({@code RESOURCE_SYNCED} / {@code RESOURCE_SYNC_FAILED})
 * or synchronous HTTP sync/refresh calls.
 */
@Service
public class ResourceSyncStateService {

    public static final String CONSUMER_RESOURCE_SYNC = "platform.agent.resource_sync";

    private final ResourceRepository resourceRepository;
    private final InboxService inboxService;

    public ResourceSyncStateService(
            ResourceRepository resourceRepository,
            InboxService inboxService
    ) {
        this.resourceRepository = resourceRepository;
        this.inboxService = inboxService;
    }

    @Transactional
    public InboxOutcome recordInboundResourceSyncEvent(
            String messageId,
            UUID resourceId,
            UUID spaceId,
            boolean succeeded,
            String kwSourceId,
            String commitSha,
            String errorCode,
            Instant occurredAt
    ) {
        return recordInboundResourceSyncEvent(
                messageId,
                resourceId,
                spaceId,
                succeeded,
                kwSourceId,
                commitSha,
                errorCode,
                null,
                occurredAt
        );
    }

    @Transactional
    public InboxOutcome recordInboundResourceSyncEvent(
            String messageId,
            UUID resourceId,
            UUID spaceId,
            boolean succeeded,
            String kwSourceId,
            String commitSha,
            String errorCode,
            String errorMessage,
            Instant occurredAt
    ) {
        Instant effectiveTime = occurredAt == null ? Instant.now() : occurredAt;
        if (inboxService.findExisting(CONSUMER_RESOURCE_SYNC, messageId).isPresent()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_RESOURCE_SYNC,
                    messageId + ":dup:" + UUID.randomUUID(),
                    null,
                    succeeded ? "RESOURCE_SYNCED" : "RESOURCE_SYNC_FAILED",
                    InboxOutcome.DUPLICATE_IGNORED,
                    "Duplicate resource sync event ignored for messageId=" + messageId,
                    effectiveTime
            );
            return InboxOutcome.DUPLICATE_IGNORED;
        }

        Optional<ResourceEntity> lockedOpt = resourceRepository.findByIdForUpdate(resourceId)
                .filter(r -> r.getSpaceId().equals(spaceId));
        if (lockedOpt.isEmpty()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_RESOURCE_SYNC,
                    messageId,
                    null,
                    succeeded ? "RESOURCE_SYNCED" : "RESOURCE_SYNC_FAILED",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Resource not found in spaceId for sync update: " + resourceId,
                    effectiveTime
            );
            return InboxOutcome.REJECTED_STALE_STATE;
        }

        ResourceEntity resource = lockedOpt.get();
        if (resource.getStatus() == ResourceStatus.DELETED
                || (resource.getType() == ResourceType.WEB_PAGE && !resource.isImportedWebPage())
                || resource.getPendingKwJobId() != null
                || (!succeeded && resource.getAgentSyncStatus() == AgentSyncStatus.SYNCED)) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_RESOURCE_SYNC,
                    messageId,
                    null,
                    succeeded ? "RESOURCE_SYNCED" : "RESOURCE_SYNC_FAILED",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Resource cannot accept an MQ sync update: " + resourceId,
                    effectiveTime
            );
            return InboxOutcome.REJECTED_STALE_STATE;
        }

        if (succeeded) {
            resource.markSynced(kwSourceId, commitSha, null, null, effectiveTime);
        } else {
            resource.attachExternalSourceId(kwSourceId, effectiveTime);
            String failureReason = (errorMessage != null && !errorMessage.isBlank())
                    ? errorMessage.trim()
                    : (errorCode != null && !errorCode.isBlank() ? errorCode.trim() : null);
            resource.markSyncFailed(failureReason, effectiveTime);
        }
        resourceRepository.saveAndFlush(resource);

        inboxService.recordReceiptInTransaction(
                CONSUMER_RESOURCE_SYNC,
                messageId,
                null,
                succeeded ? "RESOURCE_SYNCED" : "RESOURCE_SYNC_FAILED",
                InboxOutcome.PROCESSED,
                succeeded
                        ? "Synced resource " + resourceId + " -> kwSourceId=" + kwSourceId
                        : "Sync failed for resource " + resourceId + " (" + errorCode + ")",
                effectiveTime
        );
        return InboxOutcome.PROCESSED;
    }

    @Transactional
    public InboxOutcome recordInboundResourceSyncingEvent(
            String messageId,
            UUID resourceId,
            UUID spaceId,
            String kwSourceId,
            Instant occurredAt
    ) {
        Instant effectiveTime = occurredAt == null ? Instant.now() : occurredAt;
        if (inboxService.findExisting(CONSUMER_RESOURCE_SYNC, messageId).isPresent()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_RESOURCE_SYNC,
                    messageId + ":dup:" + UUID.randomUUID(),
                    null,
                    "RESOURCE_SYNCING",
                    InboxOutcome.DUPLICATE_IGNORED,
                    "Duplicate resource syncing event ignored for messageId=" + messageId,
                    effectiveTime
            );
            return InboxOutcome.DUPLICATE_IGNORED;
        }

        Optional<ResourceEntity> lockedOpt = resourceRepository.findByIdForUpdate(resourceId)
                .filter(r -> r.getSpaceId().equals(spaceId));
        if (lockedOpt.isEmpty()) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_RESOURCE_SYNC,
                    messageId,
                    null,
                    "RESOURCE_SYNCING",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Resource not found in spaceId for syncing update: " + resourceId,
                    effectiveTime
            );
            return InboxOutcome.REJECTED_STALE_STATE;
        }

        ResourceEntity resource = lockedOpt.get();
        if (resource.getStatus() == ResourceStatus.DELETED
                || resource.getAgentSyncStatus() != AgentSyncStatus.SYNC_PENDING
                || resource.getPendingKwJobId() != null) {
            inboxService.recordReceiptInTransaction(
                    CONSUMER_RESOURCE_SYNC,
                    messageId,
                    null,
                    "RESOURCE_SYNCING",
                    InboxOutcome.REJECTED_STALE_STATE,
                    "Ignored late/stale RESOURCE_SYNCING for resource " + resourceId
                            + " (status=" + resource.getAgentSyncStatus() + ")",
                    effectiveTime
            );
            return InboxOutcome.REJECTED_STALE_STATE;
        }

        if (kwSourceId != null && !kwSourceId.isBlank()) {
            resource.attachExternalSourceId(kwSourceId, effectiveTime);
        }
        resource.markSyncStage(ResourceSyncStage.INDEXING, effectiveTime);
        resourceRepository.saveAndFlush(resource);

        inboxService.recordReceiptInTransaction(
                CONSUMER_RESOURCE_SYNC,
                messageId,
                null,
                "RESOURCE_SYNCING",
                InboxOutcome.PROCESSED,
                "Resource " + resourceId + " entered INDEXING stage",
                effectiveTime
        );
        return InboxOutcome.PROCESSED;
    }

    @Transactional
    public void updateKwJobStage(UUID resourceId, String jobId, ResourceSyncStage stage) {
        if (stage == null) {
            return;
        }
        resourceRepository.findByIdForUpdate(resourceId)
                .filter(r -> r.getStatus() != ResourceStatus.DELETED)
                .filter(r -> r.getAgentSyncStatus() == AgentSyncStatus.SYNC_PENDING)
                .filter(r -> Objects.equals(r.getPendingKwJobId(), jobId))
                .ifPresent(resource -> {
                    if (resource.markSyncStage(stage, Instant.now())) {
                        resourceRepository.saveAndFlush(resource);
                    }
                });
    }

    @Transactional
    public void completeKwJob(UUID resourceId, String jobId, boolean succeeded) {
        resourceRepository.findByIdForUpdate(resourceId)
                .filter(r -> r.getStatus() != ResourceStatus.DELETED)
                .filter(r -> r.getAgentSyncStatus() == AgentSyncStatus.SYNC_PENDING)
                .filter(r -> Objects.equals(r.getPendingKwJobId(), jobId))
                .ifPresent(resource -> {
                    Instant now = Instant.now();
                    if (succeeded) {
                        resource.markSynced(null, resource.getPendingKwCommitSha(), null, null, now);
                    } else {
                        resource.markSyncFailed("KnowledgeWeaver 后台索引任务执行失败，请重试同步或检查来源配置", now);
                    }
                });
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordWebUpdateFetchFailure(
            UUID resourceId,
            UUID spaceId,
            String reason,
            Instant now
    ) {
        resourceRepository.findByIdForUpdate(resourceId)
                .filter(r -> r.getSpaceId().equals(spaceId))
                .filter(ResourceEntity::isImportedWebPage)
                .filter(r -> r.getStatus() == ResourceStatus.STORED)
                .ifPresent(resource -> {
                    resource.markSyncFailed(reason, now);
                    resourceRepository.saveAndFlush(resource);
                });
    }

    @Transactional
    public void persistResolvedExternalSourceId(UUID resourceId, UUID spaceId, String kwSourceId) {
        if (kwSourceId == null || kwSourceId.isBlank()) {
            return;
        }
        resourceRepository.findByIdForUpdate(resourceId)
                .filter(r -> r.getSpaceId().equals(spaceId))
                .filter(r -> r.getStatus() != ResourceStatus.DELETED)
                .ifPresent(resource -> {
                    resource.attachExternalSourceId(kwSourceId, Instant.now());
                    resourceRepository.saveAndFlush(resource);
                });
    }
}
