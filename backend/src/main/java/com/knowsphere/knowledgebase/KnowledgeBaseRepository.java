package com.knowsphere.knowledgebase;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface KnowledgeBaseRepository extends JpaRepository<KnowledgeBaseEntity, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT kb FROM KnowledgeBaseEntity kb WHERE kb.id = :kbId")
    Optional<KnowledgeBaseEntity> findByIdForUpdate(@Param("kbId") UUID kbId);

    Optional<KnowledgeBaseEntity> findByIdAndSpaceId(UUID id, UUID spaceId);
}
