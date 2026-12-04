package com.knowsphere.task;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TaskRepository extends JpaRepository<TaskEntity, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT t FROM TaskEntity t WHERE t.id = :taskId")
    Optional<TaskEntity> findByIdForUpdate(@Param("taskId") UUID taskId);

    long countBySessionId(UUID sessionId);

    @Query("""
            SELECT t FROM TaskEntity t
            WHERE t.spaceId = :spaceId
              AND t.sessionId = :sessionId
              AND t.status = :status
              AND t.id <> :excludeTaskId
              AND t.createdAt <= :beforeCreatedAt
            ORDER BY t.createdAt DESC
            """)
    List<TaskEntity> findRecentSessionTasksByStatus(
            @Param("spaceId") UUID spaceId,
            @Param("sessionId") UUID sessionId,
            @Param("status") TaskStatus status,
            @Param("excludeTaskId") UUID excludeTaskId,
            @Param("beforeCreatedAt") Instant beforeCreatedAt,
            Pageable pageable
    );

    @Query("""
            SELECT t.sessionId, COUNT(t.id)
            FROM TaskEntity t
            WHERE t.sessionId IN :sessionIds
            GROUP BY t.sessionId
            """)
    List<Object[]> countGroupedBySessionIds(@Param("sessionIds") Collection<UUID> sessionIds);
}
