package com.knowsphere.task;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Component
public class TaskSseBroadcaster {

    private static final Logger log = LoggerFactory.getLogger(TaskSseBroadcaster.class);

    @FunctionalInterface
    interface EventGapLoader {
        List<TaskEventEntity> loadAfter(UUID taskId, long afterSeq);
    }

    private record PublishedFrame(long sequence, String sseEventType, String payloadJson, boolean terminal) {
    }

    static final class SubscriberState {
        final SseEmitter emitter;
        long sentSeq = 0L;
        boolean replaying;
        boolean closed = false;
        boolean needsStoreDrain = false;
        final TreeMap<Long, PublishedFrame> pending = new TreeMap<>();

        SubscriberState(SseEmitter emitter, boolean replaying) {
            this.emitter = emitter;
            this.replaying = replaying;
        }
    }

    private final EventGapLoader gapLoader;
    private final Map<UUID, Map<SseEmitter, SubscriberState>> emittersByTask = new ConcurrentHashMap<>();

    @Autowired
    public TaskSseBroadcaster(TaskEventRepository taskEventRepository) {
        this(taskEventRepository == null
                ? null
                : taskEventRepository::findByTaskIdAndEventSeqGreaterThanOrderByEventSeqAsc);
    }

    TaskSseBroadcaster() {
        this((EventGapLoader) null);
    }

    TaskSseBroadcaster(EventGapLoader gapLoader) {
        this.gapLoader = gapLoader;
    }

    /** Registers a live subscriber directly (used by unit tests and simple listeners). */
    void register(UUID taskId, SseEmitter emitter) {
        registerInternal(taskId, emitter, false);
    }

    /**
     * Registers a subscriber in replay phase before reading durable state so concurrent
     * afterCommit notifications are buffered and drained in strict monotonic order.
     */
    SubscriberState registerForReplay(UUID taskId, SseEmitter emitter) {
        return registerInternal(taskId, emitter, true);
    }

    private SubscriberState registerInternal(UUID taskId, SseEmitter emitter, boolean replaying) {
        SubscriberState state = new SubscriberState(emitter, replaying);
        emittersByTask.compute(taskId, (id, listeners) -> {
            if (listeners == null) {
                listeners = new ConcurrentHashMap<>();
            }
            listeners.put(emitter, state);
            return listeners;
        });
        Runnable cleanup = () -> remove(taskId, emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(e -> cleanup.run());
        return state;
    }

    /** Advances a subscriber's confirmed watermark monotonically (never moves backwards). */
    void replayedThrough(UUID taskId, SseEmitter emitter, long sequence) {
        Map<SseEmitter, SubscriberState> listeners = emittersByTask.get(taskId);
        if (listeners == null) {
            return;
        }
        SubscriberState sub = listeners.get(emitter);
        if (sub == null) {
            return;
        }
        synchronized (sub) {
            if (sequence > sub.sentSeq) {
                sub.sentSeq = sequence;
            }
        }
    }

    /** Sends one replay frame serialized on this subscriber; advances watermark only after send succeeds. */
    void sendReplayFrame(
            UUID taskId,
            SubscriberState sub,
            String eventId,
            String sseEventType,
            String payloadJson,
            Long sequence
    ) throws IOException {
        synchronized (sub) {
            if (sub.closed) {
                return;
            }
            if (sequence != null && sequence <= sub.sentSeq) {
                return;
            }
            sub.emitter.send(SseEmitter.event()
                    .id(eventId)
                    .name(sseEventType)
                    .data(payloadJson));
            if (sequence != null && sequence > sub.sentSeq) {
                sub.sentSeq = sequence;
            }
        }
    }

    /**
     * Completes initial replay: closes immediately if terminal, otherwise transitions to live mode
     * and drains any notifications that arrived during replay in strict ascending order.
     */
    void finishReplay(UUID taskId, SubscriberState sub, boolean alreadyTerminal) throws IOException {
        synchronized (sub) {
            if (sub.closed) {
                remove(taskId, sub.emitter);
                return;
            }
            sub.replaying = false;
            if (alreadyTerminal) {
                completeAndRemoveLocked(taskId, sub);
                return;
            }
            if (sub.needsStoreDrain && gapLoader != null) {
                drainGapFromStoreLocked(taskId, sub);
            }
            if (!sub.closed && !sub.pending.isEmpty()) {
                for (PublishedFrame frame : List.copyOf(sub.pending.values())) {
                    if (sub.closed) {
                        break;
                    }
                    if (frame.sequence() <= sub.sentSeq) {
                        continue;
                    }
                    if (frame.sequence() > sub.sentSeq + 1 && gapLoader != null) {
                        drainGapFromStoreLocked(taskId, sub);
                        if (sub.closed || frame.sequence() <= sub.sentSeq) {
                            continue;
                        }
                    }
                    sendLiveFrameLocked(
                            taskId,
                            sub,
                            frame.sequence(),
                            frame.sseEventType(),
                            frame.payloadJson(),
                            frame.terminal()
                    );
                }
            }
            sub.pending.clear();
            sub.needsStoreDrain = false;
        }
    }

    public void remove(UUID taskId, SseEmitter emitter) {
        emittersByTask.computeIfPresent(taskId, (id, listeners) -> {
            SubscriberState removed = listeners.remove(emitter);
            if (removed != null) {
                synchronized (removed) {
                    removed.closed = true;
                    removed.pending.clear();
                }
            }
            return listeners.isEmpty() ? null : listeners;
        });
    }

    public int listenerCount(UUID taskId) {
        Map<SseEmitter, SubscriberState> listeners = emittersByTask.get(taskId);
        return listeners == null ? 0 : listeners.size();
    }

    public void publish(UUID taskId, long sequence, String sseEventType, String payloadJson, boolean terminal) {
        Map<SseEmitter, SubscriberState> listeners = emittersByTask.get(taskId);
        if (listeners == null || listeners.isEmpty()) {
            return;
        }
        for (SubscriberState sub : List.copyOf(listeners.values())) {
            try {
                synchronized (sub) {
                    if (sub.closed || sequence <= sub.sentSeq) {
                        continue;
                    }
                    if (sub.replaying) {
                        sub.pending.putIfAbsent(
                                sequence,
                                new PublishedFrame(sequence, sseEventType, payloadJson, terminal)
                        );
                        if (sequence > sub.sentSeq + 1) {
                            sub.needsStoreDrain = true;
                        }
                        continue;
                    }
                    if (sequence > sub.sentSeq + 1 && gapLoader != null) {
                        drainGapFromStoreLocked(taskId, sub);
                        if (sub.closed || sequence <= sub.sentSeq) {
                            continue;
                        }
                    }
                    sendLiveFrameLocked(taskId, sub, sequence, sseEventType, payloadJson, terminal);
                }
            } catch (Exception ex) {
                log.debug("Removing disconnected SSE emitter for taskId={}", taskId, ex);
                remove(taskId, sub.emitter);
            }
        }
    }

    private void drainGapFromStoreLocked(UUID taskId, SubscriberState sub) throws IOException {
        if (gapLoader == null || sub.closed) {
            return;
        }
        List<TaskEventEntity> persisted = gapLoader.loadAfter(taskId, sub.sentSeq);
        for (TaskEventEntity event : persisted) {
            if (sub.closed) {
                break;
            }
            long seq = event.getEventSeq();
            if (seq <= sub.sentSeq) {
                continue;
            }
            boolean isTerminal = event.getStatus() != null && event.getStatus().isTerminal();
            sendLiveFrameLocked(taskId, sub, seq, event.getSseEventType(), event.getPayloadJson(), isTerminal);
        }
    }

    private void sendLiveFrameLocked(
            UUID taskId,
            SubscriberState sub,
            long sequence,
            String sseEventType,
            String payloadJson,
            boolean terminal
    ) throws IOException {
        sub.emitter.send(SseEmitter.event()
                .id(TaskEventEntity.formatEventId(sequence))
                .name(sseEventType)
                .data(payloadJson));
        sub.sentSeq = sequence;
        if (terminal) {
            completeAndRemoveLocked(taskId, sub);
        }
    }

    private void completeAndRemoveLocked(UUID taskId, SubscriberState sub) {
        if (sub.closed) {
            return;
        }
        sub.closed = true;
        sub.pending.clear();
        try {
            sub.emitter.complete();
        } finally {
            remove(taskId, sub.emitter);
        }
    }
}
