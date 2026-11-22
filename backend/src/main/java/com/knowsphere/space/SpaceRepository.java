package com.knowsphere.space;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SpaceRepository extends JpaRepository<SpaceEntity, UUID> {

    Optional<SpaceEntity> findByPersonalOwnerUserId(UUID personalOwnerUserId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM SpaceEntity s WHERE s.id = :spaceId")
    Optional<SpaceEntity> findByIdForUpdate(@Param("spaceId") UUID spaceId);
}
