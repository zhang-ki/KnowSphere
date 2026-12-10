package com.knowsphere.shared;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.MapperFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class IdempotencyService {

    private static final Duration DEFAULT_TTL = Duration.ofHours(24);
    private static final int MAX_KEY_LENGTH = 128;

    private final IdempotencyRecordRepository repository;
    private final ObjectMapper objectMapper;
    private final ObjectMapper canonicalMapper;
    private final TransactionTemplate requiresNewTx;
    private final TransactionTemplate readOnlyTx;

    public IdempotencyService(
            IdempotencyRecordRepository repository,
            ObjectMapper objectMapper,
            PlatformTransactionManager transactionManager
    ) {
        this.repository = repository;
        this.objectMapper = objectMapper;
        this.canonicalMapper = JsonMapper.builder()
                .configure(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY, true)
                .configure(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS, true)
                .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
                .findAndAddModules()
                .build();
        this.requiresNewTx = new TransactionTemplate(transactionManager);
        this.requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readOnlyTx = new TransactionTemplate(transactionManager);
        this.readOnlyTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readOnlyTx.setReadOnly(true);
    }

    public <T> ResponseEntity<T> execute(
            UUID actorUserId,
            String httpMethod,
            String requestPath,
            String rawIdempotencyKey,
            Object requestPayload,
            HttpStatus createdStatus,
            Class<T> responseType,
            Supplier<T> action
    ) {
        return executePrepared(
                actorUserId,
                httpMethod,
                requestPath,
                rawIdempotencyKey,
                requestPayload,
                createdStatus,
                responseType,
                () -> null,
                ignored -> action.get()
        );
    }

    public <P, T> ResponseEntity<T> executePrepared(
            UUID actorUserId,
            String httpMethod,
            String requestPath,
            String rawIdempotencyKey,
            Object requestPayload,
            HttpStatus createdStatus,
            Class<T> responseType,
            Supplier<P> prepareOutsideTx,
            Function<P, T> actionInTx
    ) {
        if (rawIdempotencyKey == null) {
            P prepared = prepareOutsideTx.get();
            T created = requiresNewTx.execute(status -> actionInTx.apply(prepared));
            return ResponseEntity.status(createdStatus).body(created);
        }

        String idempotencyKey = validateKey(rawIdempotencyKey);
        String requestHash = hashPayload(requestPayload);

        Optional<T> existing = findExistingOrThrowConflict(
                actorUserId,
                httpMethod,
                requestPath,
                idempotencyKey,
                requestHash,
                responseType
        );
        if (existing.isPresent()) {
            return ResponseEntity.status(createdStatus).body(existing.get());
        }

        P prepared = prepareOutsideTx.get();

        try {
            T created = requiresNewTx.execute(status -> {
                T result = actionInTx.apply(prepared);
                saveRecord(
                        actorUserId,
                        httpMethod,
                        requestPath,
                        idempotencyKey,
                        requestHash,
                        createdStatus.value(),
                        result
                );
                return result;
            });
            return ResponseEntity.status(createdStatus).body(created);
        } catch (RuntimeException ex) {
            Optional<T> raceWinner = findExistingOrThrowConflict(
                    actorUserId,
                    httpMethod,
                    requestPath,
                    idempotencyKey,
                    requestHash,
                    responseType
            );
            if (raceWinner.isPresent()) {
                return ResponseEntity.status(createdStatus).body(raceWinner.get());
            }
            throw ex;
        }
    }

    private String validateKey(String rawKey) {
        String trimmed = rawKey.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_KEY_LENGTH) {
            throw ApiException.invalidArgument(
                    "Idempotency-Key 长度必须在 1 到 128 个字符之间",
                    List.of(new ErrorDetail("Idempotency-Key", "INVALID_LENGTH", "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key 不符合长度约束"))
            );
        }
        return trimmed;
    }

    private <T> Optional<T> findExistingOrThrowConflict(
            UUID actorUserId,
            String httpMethod,
            String requestPath,
            String idempotencyKey,
            String requestHash,
            Class<T> responseType
    ) {
        IdempotencyRecordEntity record = readOnlyTx.execute(status ->
                repository.findByActorUserIdAndHttpMethodAndRequestPathAndIdempotencyKey(
                        actorUserId,
                        httpMethod,
                        requestPath,
                        idempotencyKey
                ).orElse(null)
        );

        if (record == null) {
            return Optional.empty();
        }
        if (!record.getRequestHash().equals(requestHash)) {
            throw ApiException.idempotencyConflict();
        }
        try {
            return Optional.of(objectMapper.readValue(record.getResponseBody(), responseType));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to deserialize idempotent response", ex);
        }
    }

    private <T> void saveRecord(
            UUID actorUserId,
            String httpMethod,
            String requestPath,
            String idempotencyKey,
            String requestHash,
            int responseStatus,
            T responseBody
    ) {
        String jsonBody;
        try {
            jsonBody = objectMapper.writeValueAsString(responseBody);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize idempotent response", ex);
        }

        Instant now = Instant.now();
        IdempotencyRecordEntity entity = new IdempotencyRecordEntity(
                UUID.randomUUID(),
                actorUserId,
                httpMethod,
                requestPath,
                idempotencyKey,
                requestHash,
                responseStatus,
                jsonBody,
                now,
                now.plus(DEFAULT_TTL)
        );
        repository.saveAndFlush(entity);
    }

    private String hashPayload(Object payload) {
        try {
            String canonical = canonicalMapper.writeValueAsString(payload);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(canonical.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (JsonProcessingException | NoSuchAlgorithmException ex) {
            throw new IllegalStateException("Failed to hash request payload", ex);
        }
    }
}
