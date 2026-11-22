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
}
