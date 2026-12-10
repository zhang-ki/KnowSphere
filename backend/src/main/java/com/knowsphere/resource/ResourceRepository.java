package com.knowsphere.resource;

import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ResourceRepository extends JpaRepository<ResourceEntity, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM ResourceEntity r WHERE r.id = :resourceId")
    Optional<ResourceEntity> findByIdForUpdate(@Param("resourceId") UUID resourceId);

    Optional<ResourceEntity> findByIdAndSpaceId(UUID id, UUID spaceId);

    List<PendingKwSync> findByPendingKwJobIdIsNotNull();

    interface PendingKwSync {
        UUID getId();
        UUID getSpaceId();
        String getPendingKwJobId();
    }

    List<ResourceEntity> findBySpaceIdAndKnowledgeBaseIdInAndStatusNotIn(
            UUID spaceId,
            Collection<UUID> knowledgeBaseIds,
            Collection<ResourceStatus> excludedStatuses
    );

    boolean existsBySpaceIdAndKnowledgeBaseIdInAndStatusIn(
            UUID spaceId,
            Collection<UUID> knowledgeBaseIds,
            Collection<ResourceStatus> statuses
    );

    long countByKnowledgeBaseIdAndStatusNot(UUID knowledgeBaseId, ResourceStatus excludedStatus);

    @Query("""
            SELECT r.knowledgeBaseId, COUNT(r.id)
            FROM ResourceEntity r
            WHERE r.knowledgeBaseId IN :kbIds
              AND r.status <> :excludedStatus
            GROUP BY r.knowledgeBaseId
            """)
    List<Object[]> countGroupedByKnowledgeBaseIds(
            @Param("kbIds") Collection<UUID> kbIds,
            @Param("excludedStatus") ResourceStatus excludedStatus
    );

    @Query("""
            SELECT r.knowledgeBaseId,
                   COUNT(r.id),
                   SUM(CASE WHEN r.status <> :archivedStatus AND (
                       r.agentSyncStatus = :syncedStatus
                       OR (r.lastSyncedAt IS NOT NULL AND r.externalSourceId IS NOT NULL AND r.agentSyncStatus IN :updatableSyncedStatuses)
                   ) THEN 1 ELSE 0 END),
                   SUM(CASE WHEN r.status <> :archivedStatus AND r.agentSyncStatus IN :indexingStatuses THEN 1 ELSE 0 END),
                   SUM(CASE WHEN r.status <> :archivedStatus AND r.agentSyncStatus = :failedStatus THEN 1 ELSE 0 END),
                   SUM(CASE WHEN r.status <> :archivedStatus AND r.agentSyncStatus = :bookmarkStatus THEN 1 ELSE 0 END),
                   SUM(CASE WHEN r.status = :archivedStatus THEN 1 ELSE 0 END)
            FROM ResourceEntity r
            WHERE r.knowledgeBaseId IN :kbIds
              AND r.status <> :deletedStatus
            GROUP BY r.knowledgeBaseId
            """)
    List<Object[]> countReadinessGroupedByKnowledgeBaseIds(
            @Param("kbIds") Collection<UUID> kbIds,
            @Param("deletedStatus") ResourceStatus deletedStatus,
            @Param("archivedStatus") ResourceStatus archivedStatus,
            @Param("syncedStatus") AgentSyncStatus syncedStatus,
            @Param("updatableSyncedStatuses") Collection<AgentSyncStatus> updatableSyncedStatuses,
            @Param("indexingStatuses") Collection<AgentSyncStatus> indexingStatuses,
            @Param("failedStatus") AgentSyncStatus failedStatus,
            @Param("bookmarkStatus") AgentSyncStatus bookmarkStatus
    );
}
