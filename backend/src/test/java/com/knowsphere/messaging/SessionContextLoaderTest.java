package com.knowsphere.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.task.ResultReferenceEntity;
import com.knowsphere.task.ResultReferenceRepository;
import com.knowsphere.task.TaskEntity;
import com.knowsphere.task.TaskRepository;
import com.knowsphere.task.TaskResultRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class SessionContextLoaderTest {
    @Test
    void returningToFirstScopeRequiresActiveReferencesAndKeepsStrictVerification() {
        var tasks = mock(TaskRepository.class);
        var refs = mock(ResultReferenceRepository.class);
        var loader = new SessionContextLoader(new ObjectMapper(), tasks, mock(TaskResultRepository.class),
                null, null, null, refs);
        var firstKb = UUID.randomUUID();
        var otherKb = UUID.randomUUID();
        var doc = UUID.randomUUID();
        var history = IntStream.rangeClosed(1, 6).mapToObj(i -> {
            var task = mock(TaskEntity.class);
            when(task.getId()).thenReturn(UUID.randomUUID());
            when(task.getInputQuestion()).thenReturn("Topic " + i);
            when(task.getCreatedAt()).thenReturn(Instant.EPOCH.plusSeconds(i));
            when(task.getKnowledgeBaseIdsJson()).thenReturn("[\"" + (i == 1 ? firstKb : otherKb) + "\"]");
            return task;
        }).toList();
        when(tasks.findRecentSessionTasksByStatus(any(), any(), any(), any(), any(), any()))
                .thenReturn(history.reversed());
        var ref = mock(ResultReferenceEntity.class);
        when(ref.getResourceId()).thenReturn(doc);
        when(refs.findByTaskIdOrderByOrdinalAsc(history.getFirst().getId())).thenReturn(List.of(ref));
        var current = mock(TaskEntity.class);
        when(current.getId()).thenReturn(UUID.randomUUID());
        when(current.getSessionId()).thenReturn(UUID.randomUUID());
        when(current.getSpaceId()).thenReturn(UUID.randomUUID());
        when(current.getCreatedAt()).thenReturn(Instant.now());
        when(current.getInputQuestion()).thenReturn("回到第一轮");
        when(current.getKnowledgeBaseIdsJson()).thenReturn("[\"" + firstKb + "\"]");
        var result = loader.load(current, Set.of(doc));
        assertTrue(result.scopeChanged());
        assertTrue(result.window().recentMessages().getFirst().get("content").contains("Topic 1"));
        var archived = loader.load(current, Set.of(UUID.randomUUID()));
        assertEquals("Topic 3", archived.window().recentMessages().getFirst().get("content"));
        when(current.getKnowledgeBaseIdsJson()).thenReturn("[\"" + otherKb + "\"]");
        assertEquals("Topic 3", loader.load(current, Set.of(doc)).window().recentMessages().getFirst().get("content"));
    }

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
