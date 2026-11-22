package com.knowsphere.outbox;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OutboxMessageRepository extends JpaRepository<OutboxMessageEntity, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM OutboxMessageEntity m WHERE m.id = :id")
    Optional<OutboxMessageEntity> findByIdForUpdate(@Param("id") UUID id);

    List<OutboxMessageEntity> findByAggregateTypeAndAggregateIdOrderByCreatedAtAsc(
            String aggregateType,
            UUID aggregateId
    );

    long countByStatus(OutboxStatus status);

    @Query("""
            SELECT m FROM OutboxMessageEntity m
            WHERE m.status IN :statuses
              AND m.nextAttemptAt <= :now
            ORDER BY m.nextAttemptAt ASC, m.createdAt ASC
            """)
    List<OutboxMessageEntity> findDueMessages(
            @Param("statuses") List<OutboxStatus> statuses,
            @Param("now") Instant now
    );
}
