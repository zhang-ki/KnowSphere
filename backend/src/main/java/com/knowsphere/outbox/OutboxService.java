package com.knowsphere.outbox;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.shared.RequestCorrelation;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OutboxService {

    public static final int DEFAULT_MAX_ATTEMPTS = 5;

    private final OutboxMessageRepository outboxMessageRepository;
    private final ObjectMapper objectMapper;

    public OutboxService(
            OutboxMessageRepository outboxMessageRepository,
            ObjectMapper objectMapper
    ) {
        this.outboxMessageRepository = outboxMessageRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public OutboxMessageEntity enqueueInTransaction(
            String aggregateType,
            UUID aggregateId,
            UUID spaceId,
            String logicalType,
            UUID correlationId,
            String payloadRef,
            Map<String, Object> opaqueInternalPayload
    ) {
        String payloadJson;
        try {
            payloadJson = objectMapper.writeValueAsString(
                    opaqueInternalPayload == null ? Map.of() : opaqueInternalPayload
            );
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize internal outbox payload", ex);
        }

        Instant now = Instant.now();
        OutboxMessageEntity message = new OutboxMessageEntity(
                UUID.randomUUID(),
                aggregateType,
                aggregateId,
                spaceId,
                logicalType,
                correlationId,
                RequestCorrelation.currentTraceId(),
                payloadRef,
                payloadJson,
                OutboxStatus.PENDING,
                0,
                DEFAULT_MAX_ATTEMPTS,
                now,
                null,
                now,
                now,
                null
        );
        return outboxMessageRepository.saveAndFlush(message);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Optional<OutboxMessageEntity> markPublished(UUID outboxMessageId, Instant now) {
        return markPublishedInTransaction(outboxMessageId, now);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<OutboxMessageEntity> markPublishedInTransaction(UUID outboxMessageId, Instant now) {
        Optional<OutboxMessageEntity> opt = outboxMessageRepository.findByIdForUpdate(outboxMessageId);
        if (opt.isEmpty()) {
            return Optional.empty();
        }
        OutboxMessageEntity message = opt.get();
        if (message.getStatus() == OutboxStatus.PUBLISHED) {
            return Optional.of(message);
        }
        message.markPublished(now);
        return Optional.of(outboxMessageRepository.saveAndFlush(message));
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Optional<OutboxMessageEntity> markPublishFailure(
            UUID outboxMessageId,
            String errorSummary,
            Duration backoff,
            Instant now
    ) {
        Optional<OutboxMessageEntity> opt = outboxMessageRepository.findByIdForUpdate(outboxMessageId);
        if (opt.isEmpty()) {
            return Optional.empty();
        }
        OutboxMessageEntity message = opt.get();
        if (message.getStatus() == OutboxStatus.PUBLISHED || message.getStatus() == OutboxStatus.DEAD_LETTERED) {
            return Optional.of(message);
        }
        Instant nextAttempt = now.plus(backoff == null ? Duration.ofSeconds(30) : backoff);
        message.markAttemptFailed(errorSummary, nextAttempt, now);
        return Optional.of(outboxMessageRepository.saveAndFlush(message));
    }

    @Transactional
    public Optional<OutboxMessageEntity> requeueDeadLettered(UUID outboxMessageId, Instant now) {
        return outboxMessageRepository.findByIdForUpdate(outboxMessageId)
                .filter(m -> m.getStatus() == OutboxStatus.DEAD_LETTERED)
                .map(m -> {
                    m.requeueForReplay(now);
                    return outboxMessageRepository.saveAndFlush(m);
                });
    }

    @Transactional(readOnly = true)
    public List<OutboxMessageEntity> findByAggregate(String aggregateType, UUID aggregateId) {
        return outboxMessageRepository.findByAggregateTypeAndAggregateIdOrderByCreatedAtAsc(aggregateType, aggregateId);
    }
}
