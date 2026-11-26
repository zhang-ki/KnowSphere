package com.knowsphere.auth;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface EmailVerificationCodeRepository extends JpaRepository<EmailVerificationCodeEntity, UUID> {

    Optional<EmailVerificationCodeEntity> findFirstByEmailNormalizedAndPurposeOrderByCreatedAtDesc(
            String emailNormalized,
            String purpose
    );

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<EmailVerificationCodeEntity> findTopByEmailNormalizedAndPurposeOrderByCreatedAtDesc(
            String emailNormalized,
            String purpose
    );
}
