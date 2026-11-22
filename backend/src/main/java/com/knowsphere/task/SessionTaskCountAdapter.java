package com.knowsphere.task;

import com.knowsphere.session.SessionTaskCountPort;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class SessionTaskCountAdapter implements SessionTaskCountPort {

    private final TaskRepository taskRepository;

    public SessionTaskCountAdapter(TaskRepository taskRepository) {
        this.taskRepository = taskRepository;
    }

    @Override
    @Transactional(readOnly = true)
    public long countTasksBySessionId(UUID sessionId) {
        return taskRepository.countBySessionId(sessionId);
    }

    @Override
    @Transactional(readOnly = true)
    public Map<UUID, Long> countTasksBySessionIds(Collection<UUID> sessionIds) {
        if (sessionIds == null || sessionIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, Long> counts = new HashMap<>();
        for (Object[] row : taskRepository.countGroupedBySessionIds(sessionIds)) {
            UUID sessionId = (UUID) row[0];
            Long count = (Long) row[1];
            counts.put(sessionId, count);
        }
        return counts;
    }
}
