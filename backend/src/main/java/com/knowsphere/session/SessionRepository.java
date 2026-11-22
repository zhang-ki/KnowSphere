package com.knowsphere.session;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SessionRepository extends JpaRepository<SessionEntity, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM SessionEntity s WHERE s.id = :sessionId")
    Optional<SessionEntity> findByIdForUpdate(@Param("sessionId") UUID sessionId);

    Optional<SessionEntity> findByIdAndSpaceId(UUID sessionId, UUID spaceId);
}
