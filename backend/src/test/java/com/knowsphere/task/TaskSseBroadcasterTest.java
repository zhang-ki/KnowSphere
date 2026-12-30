package com.knowsphere.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

class TaskSseBroadcasterTest {

    static class RecordingEmitter extends SseEmitter {
        final List<String> frames = new CopyOnWriteArrayList<>();
        volatile boolean completed = false;
        volatile boolean failOnSend = false;

        RecordingEmitter() {
            super(60_000L);
        }

        @Override
        public void send(SseEventBuilder builder) throws IOException {
            if (failOnSend) {
                throw new IOException("simulated client disconnect");
            }
            StringBuilder sb = new StringBuilder();
            for (ResponseBodyEmitter.DataWithMediaType part : builder.build()) {
                sb.append(part.getData());
            }
            frames.add(sb.toString());
        }

        @Override
        public void complete() {
            completed = true;
        }
    }

    @Test
    void staleSnapshotCannotAcknowledgeNewerCommittedTransitions() {
        var active = mock(TaskEventEntity.class);
        var done = mock(TaskEventEntity.class);
        when(active.getEventId()).thenReturn("evt_0003");
        when(active.getStatus()).thenReturn(TaskStatus.RUNNING);
        when(done.getEventId()).thenReturn("evt_0004");
        when(done.getStatus()).thenReturn(TaskStatus.SUCCEEDED);
        var events = List.of(active, done);
        assertThat(TaskService.snapshotCursor(TaskStatus.RUNNING, events)).isEqualTo("evt_0003");
        assertThat(TaskService.snapshotCursor(TaskStatus.SUCCEEDED, events)).isEqualTo("evt_0004");
    }

    @Test
    void overlappingReplaySkipsOnlyAlreadyReplayedFramesPerSubscriber() throws Exception {
        var broadcaster = new TaskSseBroadcaster();
        var id = UUID.randomUUID();
        var old = mock(SseEmitter.class);
        var fresh = mock(SseEmitter.class);
        broadcaster.register(id, old);
        broadcaster.register(id, fresh);
        broadcaster.replayedThrough(id, old, 2);
        broadcaster.replayedThrough(id, fresh, 3);
        broadcaster.publish(id, 3, "task.status", "RUNNING", false);
        verify(old).send(any(SseEmitter.SseEventBuilder.class));
        verify(fresh, never()).send(any(SseEmitter.SseEventBuilder.class));
        broadcaster.publish(id, 4, "task.completed", "SUCCEEDED", true);
        broadcaster.publish(id, 4, "task.completed", "SUCCEEDED", true);
        verify(old, times(2)).send(any(SseEmitter.SseEventBuilder.class));
        verify(fresh).send(any(SseEmitter.SseEventBuilder.class));
        verify(fresh).complete();
        verify(old).complete();
    }

    @Test
    void s02NonTerminalDuplicateAndConcurrentPublishDeliversExactlyOnceThenAllowsNextSeq() throws Exception {
        var broadcaster = new TaskSseBroadcaster();
        var id = UUID.randomUUID();
        var emitter = new RecordingEmitter();
        broadcaster.register(id, emitter);
        broadcaster.replayedThrough(id, emitter, 2L);

        // Sequential duplicate non-terminal publish
        broadcaster.publish(id, 3L, "task.progress", "{\"seq\":3}", false);
        broadcaster.publish(id, 3L, "task.progress", "{\"seq\":3}", false);
        assertThat(emitter.frames).hasSize(1);

        // Concurrent duplicate non-terminal publish synchronized by barrier
        CyclicBarrier barrier = new CyclicBarrier(2);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<?> f1 = pool.submit(() -> {
                try {
                    barrier.await();
                    broadcaster.publish(id, 4L, "task.progress", "{\"seq\":4}", false);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            });
            Future<?> f2 = pool.submit(() -> {
                try {
                    barrier.await();
                    broadcaster.publish(id, 4L, "task.progress", "{\"seq\":4}", false);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            });
            f1.get();
            f2.get();
        } finally {
            pool.shutdownNow();
        }
        assertThat(emitter.frames).hasSize(2);

        // Next sequence arrives cleanly and completes
        broadcaster.publish(id, 5L, "task.completed", "{\"seq\":5}", true);
        assertThat(emitter.frames).hasSize(3);
        assertThat(emitter.completed).isTrue();
    }

    @Test
    void s03OutOfOrderNotificationsDrainPersistedEventsStrictlyInOrderWithoutDroppingEarlierSeq() {
        var id = UUID.randomUUID();
        Instant now = Instant.now();
        TaskEventEntity e3 = new TaskEventEntity(
                UUID.randomUUID(), id, 3L, "evt_0003", "task.progress", "TASK_PROGRESS",
                TaskStatus.RUNNING, TaskStatus.RUNNING, null, null, "working", "{\"seq\":3}",
                "test", "d3-" + id, now
        );
        TaskEventEntity e4 = new TaskEventEntity(
                UUID.randomUUID(), id, 4L, "evt_0004", "task.completed", "TASK_SUCCEEDED",
                TaskStatus.SUCCEEDED, TaskStatus.RUNNING, null, null, null, "{\"seq\":4}",
                "test", "d4-" + id, now
        );
        var repo = mock(TaskEventRepository.class);
        when(repo.findByTaskIdAndEventSeqGreaterThanOrderByEventSeqAsc(id, 2L))
                .thenReturn(List.of(e3, e4));

        var broadcaster = new TaskSseBroadcaster(repo);
        var emitter = new RecordingEmitter();
        broadcaster.register(id, emitter);
        broadcaster.replayedThrough(id, emitter, 2L);

        // Notifications arrive out of order: 4 first, then 3
        broadcaster.publish(id, 4L, "task.completed", "{\"seq\":4}", true);
        broadcaster.publish(id, 3L, "task.progress", "{\"seq\":3}", false);

        assertThat(emitter.frames).hasSize(2);
        assertThat(emitter.frames.get(0)).contains("evt_0003");
        assertThat(emitter.frames.get(1)).contains("evt_0004");
        assertThat(emitter.completed).isTrue();
        assertThat(broadcaster.listenerCount(id)).isZero();
    }

    @Test
    void s06DisconnectAndSendErrorDoNotAffectConcurrentSubscribersWithDifferentCursors() {
        var broadcaster = new TaskSseBroadcaster();
        var id = UUID.randomUUID();
        var broken = new RecordingEmitter();
        broken.failOnSend = true;
        var behind = new RecordingEmitter();
        var ahead = new RecordingEmitter();

        broadcaster.register(id, broken);
        broadcaster.register(id, behind);
        broadcaster.register(id, ahead);
        broadcaster.replayedThrough(id, broken, 1L);
        broadcaster.replayedThrough(id, behind, 1L);
        broadcaster.replayedThrough(id, ahead, 3L);

        broadcaster.publish(id, 2L, "task.status", "{\"seq\":2}", false);
        broadcaster.publish(id, 3L, "task.status", "{\"seq\":3}", false);
        broadcaster.publish(id, 4L, "task.completed", "{\"seq\":4}", true);

        assertThat(broken.frames).isEmpty();
        assertThat(behind.frames).hasSize(3);
        assertThat(ahead.frames).hasSize(1);
        assertThat(ahead.frames.get(0)).contains("evt_0004");
        assertThat(behind.completed).isTrue();
        assertThat(ahead.completed).isTrue();
        assertThat(broadcaster.listenerCount(id)).isZero();
    }
}
