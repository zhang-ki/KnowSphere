package com.knowsphere.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;

import java.time.Instant;
import java.util.Map;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class SessionContextLoaderTest {
    @Test
    void explicitRecallPreservesFirstQuestionWithoutReplayingItsAnswer() {
        var turns = IntStream.rangeClosed(1, 6)
                .mapToObj(i -> new SessionContextCompactor.PriorTurn(
                        Instant.EPOCH.plusSeconds(i), "Question " + i, "Answer " + i))
                .toList();
        var window = SessionContextCompactor.buildWindow(turns, null, null, 0);
        for (String query : new String[]{"回到第一轮", "What was our very first question?"}) {
            var anchored = SessionContextLoader.anchorFirstQuestion(window, query, turns);
            assertEquals(Map.of("role", "user", "content", "[First question / 首轮问题] Question 1"),
                    anchored.recentMessages().getFirst());
            assertEquals(window.recentMessages(), anchored.recentMessages().subList(1, 9));
            assertSame(window.turnsToCompress(), anchored.turnsToCompress());
            assertEquals(window.effectiveSummary(), anchored.effectiveSummary());
        }
        assertSame(window, SessionContextLoader.anchorFirstQuestion(window, "What about today?", turns));
    }
}
