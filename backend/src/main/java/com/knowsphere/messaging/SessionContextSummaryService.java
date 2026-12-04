package com.knowsphere.messaging;

import com.knowsphere.session.SessionRepository;
import java.time.Instant;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Persists rolling session context summaries in an isolated REQUIRES_NEW transaction so writes
 * triggered from outbox afterCommit hooks or RabbitMQ listener threads always commit atomically.
 */
@Service
public class SessionContextSummaryService {

    private final SessionRepository sessionRepository;

    public SessionContextSummaryService(SessionRepository sessionRepository) {
        this.sessionRepository = sessionRepository;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void persistSummary(
            UUID sessionId,
            String summary,
            Instant coveredUntil,
            int coveredTurns,
            Instant now
    ) {
        if (sessionId == null || summary == null || summary.isBlank()) {
            return;
        }
        String normalized = SessionContextCompactor.normalizeSummary(summary);
        if (normalized.isEmpty()) {
            return;
        }
        sessionRepository.findById(sessionId).ifPresent(session -> {
            Instant existingCovered = session.getSummaryCoveredUntil();
            if (existingCovered != null && coveredUntil != null && coveredUntil.isBefore(existingCovered)) {
                return;
            }
            Instant effectiveCovered = coveredUntil != null ? coveredUntil : existingCovered;
            int effectiveTurns = Math.max(session.getSummaryCoveredTurns(), coveredTurns);
            session.updateContextSummary(
                    normalized,
                    effectiveCovered,
                    effectiveTurns,
                    now != null ? now : Instant.now()
            );
            sessionRepository.saveAndFlush(session);
        });
    }
}
