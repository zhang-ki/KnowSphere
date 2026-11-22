package com.knowsphere.session;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

public interface SessionTaskCountPort {

    long countTasksBySessionId(UUID sessionId);

    Map<UUID, Long> countTasksBySessionIds(Collection<UUID> sessionIds);
}
