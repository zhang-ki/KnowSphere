package com.knowsphere.shared;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface IdempotencyRecordRepository extends JpaRepository<IdempotencyRecordEntity, UUID> {

    Optional<IdempotencyRecordEntity> findByActorUserIdAndHttpMethodAndRequestPathAndIdempotencyKey(
            UUID actorUserId,
            String httpMethod,
            String requestPath,
            String idempotencyKey
    );
}
