package com.knowsphere.task;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskKnowledgeBaseRepository extends JpaRepository<TaskKnowledgeBaseEntity, UUID> {

    List<TaskKnowledgeBaseEntity> findByTaskIdOrderByOrdinalAsc(UUID taskId);

    List<TaskKnowledgeBaseEntity> findByTaskIdInOrderByTaskIdAscOrdinalAsc(Collection<UUID> taskIds);
}
