package com.knowsphere.task;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ResultReferenceRepository extends JpaRepository<ResultReferenceEntity, UUID> {

    List<ResultReferenceEntity> findByTaskIdOrderByOrdinalAsc(UUID taskId);

    List<ResultReferenceEntity> findByTaskIdInOrderByTaskIdAscOrdinalAsc(Collection<UUID> taskIds);
}
