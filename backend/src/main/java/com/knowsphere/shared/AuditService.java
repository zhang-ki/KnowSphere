package com.knowsphere.shared;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditService {

    private final AuditEventRepository auditEventRepository;
    private final ObjectMapper objectMapper;

    public AuditService(AuditEventRepository auditEventRepository, ObjectMapper objectMapper) {
        this.auditEventRepository = auditEventRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public AuditEventEntity record(
            UUID actorUserId,
            String action,
            String objectType,
            UUID objectId,
            UUID spaceId,
            Map<String, Object> metadata
    ) {
        String metadataJson;
        try {
            metadataJson = objectMapper.writeValueAsString(metadata == null ? Map.of() : metadata);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize audit metadata", ex);
        }

        AuditEventEntity event = new AuditEventEntity(
                UUID.randomUUID(),
                actorUserId,
                action,
                objectType,
                objectId,
                spaceId,
                RequestCorrelation.currentRequestId(),
                RequestCorrelation.currentTraceId(),
                Instant.now(),
                metadataJson
        );
        return auditEventRepository.save(event);
    }
}
