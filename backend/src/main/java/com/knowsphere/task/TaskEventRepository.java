package com.knowsphere.task;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TaskEventRepository extends JpaRepository<TaskEventEntity, UUID> {

    List<TaskEventEntity> findByTaskIdOrderByEventSeqAsc(UUID taskId);

    List<TaskEventEntity> findByTaskIdAndEventSeqGreaterThanOrderByEventSeqAsc(UUID taskId, long afterSeq);

    Optional<TaskEventEntity> findByTaskIdAndEventId(UUID taskId, String eventId);

    Optional<TaskEventEntity> findFirstByTaskIdOrderByEventSeqDesc(UUID taskId);

    @Query("SELECT COALESCE(MAX(e.eventSeq), 0) FROM TaskEventEntity e WHERE e.taskId = :taskId")
    long findMaxEventSeq(@Param("taskId") UUID taskId);
}
