package com.knowsphere.task;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskResultRepository extends JpaRepository<TaskResultEntity, UUID> {

    Optional<TaskResultEntity> findByTaskId(UUID taskId);

    List<TaskResultEntity> findByTaskIdIn(Collection<UUID> taskIds);
}
