package com.knowsphere.inbox;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InboxReceiptRepository extends JpaRepository<InboxReceiptEntity, UUID> {

    Optional<InboxReceiptEntity> findByConsumerNameAndMessageId(String consumerName, String messageId);

    Optional<InboxReceiptEntity> findByDedupeKey(String dedupeKey);

    List<InboxReceiptEntity> findByTaskIdOrderByReceivedAtAsc(UUID taskId);
}
