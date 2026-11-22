package com.knowsphere.inbox;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class InboxService {

    private final InboxReceiptRepository inboxReceiptRepository;

    public InboxService(InboxReceiptRepository inboxReceiptRepository) {
        this.inboxReceiptRepository = inboxReceiptRepository;
    }

    @Transactional(readOnly = true)
    public Optional<InboxReceiptEntity> findExisting(String consumerName, String messageId) {
        String dedupeKey = buildDedupeKey(consumerName, messageId);
        return inboxReceiptRepository.findByDedupeKey(dedupeKey);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public InboxReceiptEntity recordReceiptInTransaction(
            String consumerName,
            String messageId,
            UUID taskId,
            String eventType,
            InboxOutcome outcome,
            String detailMessage,
            Instant now
    ) {
        String dedupeKey = buildDedupeKey(consumerName, messageId);
        Optional<InboxReceiptEntity> existing = inboxReceiptRepository.findByDedupeKey(dedupeKey);
        if (existing.isPresent()) {
            return existing.get();
        }
        String sanitizedDetail = detailMessage != null && detailMessage.length() > 500
                ? detailMessage.substring(0, 500)
                : detailMessage;
        InboxReceiptEntity entity = new InboxReceiptEntity(
                UUID.randomUUID(),
                consumerName,
                messageId,
                dedupeKey,
                taskId,
                eventType,
                outcome,
                sanitizedDetail,
                now,
                now
        );
        return inboxReceiptRepository.saveAndFlush(entity);
    }

    @Transactional(readOnly = true)
    public List<InboxReceiptEntity> findByTaskId(UUID taskId) {
        return inboxReceiptRepository.findByTaskIdOrderByReceivedAtAsc(taskId);
    }

    public static String buildDedupeKey(String consumerName, String messageId) {
        String raw = (consumerName == null ? "default" : consumerName.trim()) + ":" + (messageId == null ? "" : messageId.trim());
        return raw.length() <= 128 ? raw : raw.substring(0, 128);
    }
}
