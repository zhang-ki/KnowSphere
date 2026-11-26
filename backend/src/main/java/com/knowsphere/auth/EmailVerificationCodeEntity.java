package com.knowsphere.auth;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "email_verification_codes")
public class EmailVerificationCodeEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "email_normalized", nullable = false, length = 255)
    private String emailNormalized;

    @Column(name = "purpose", nullable = false, length = 32)
    private String purpose;

    @Column(name = "code_hash", nullable = false, length = 64)
    private String codeHash;

    @Column(name = "code_salt", nullable = false, length = 64)
    private String codeSalt;

    @Column(name = "attempt_count", nullable = false)
    private int attemptCount;

    @Column(name = "max_attempts", nullable = false)
    private int maxAttempts;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "consumed_at")
    private Instant consumedAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected EmailVerificationCodeEntity() {
    }

    public EmailVerificationCodeEntity(
            UUID id,
            String emailNormalized,
            String purpose,
            String codeHash,
            String codeSalt,
            int maxAttempts,
            Instant expiresAt,
            Instant createdAt
    ) {
        this.id = id;
        this.emailNormalized = emailNormalized;
        this.purpose = purpose;
        this.codeHash = codeHash;
        this.codeSalt = codeSalt;
        this.attemptCount = 0;
        this.maxAttempts = maxAttempts;
        this.expiresAt = expiresAt;
        this.createdAt = createdAt;
    }

    public UUID getId() {
        return id;
    }

    public String getEmailNormalized() {
        return emailNormalized;
    }

    public String getPurpose() {
        return purpose;
    }

    public String getCodeHash() {
        return codeHash;
    }

    public String getCodeSalt() {
        return codeSalt;
    }

    public int getAttemptCount() {
        return attemptCount;
    }

    public int getMaxAttempts() {
        return maxAttempts;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public Instant getConsumedAt() {
        return consumedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void incrementAttempt() {
        this.attemptCount += 1;
    }

    public void markConsumed(Instant now) {
        this.consumedAt = now;
    }
}
