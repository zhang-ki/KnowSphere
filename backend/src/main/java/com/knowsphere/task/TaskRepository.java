package com.knowsphere.task;

import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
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
            SELECT t.sessionId, COUNT(t.id)
            FROM TaskEntity t
            WHERE t.sessionId IN :sessionIds
            GROUP BY t.sessionId
            """)
    List<Object[]> countGroupedBySessionIds(@Param("sessionIds") Collection<UUID> sessionIds);
}
