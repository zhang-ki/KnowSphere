package com.knowsphere.task;

import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ConcurrentHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Component
public class TaskSseBroadcaster {

    private static final Logger log = LoggerFactory.getLogger(TaskSseBroadcaster.class);

    private final Map<UUID, List<SseEmitter>> emittersByTask = new ConcurrentHashMap<>();

    public void register(UUID taskId, SseEmitter emitter) {
        List<SseEmitter> list = emittersByTask.computeIfAbsent(taskId, k -> new CopyOnWriteArrayList<>());
        list.add(emitter);
        Runnable cleanup = () -> remove(taskId, emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(e -> cleanup.run());
    }

    public void remove(UUID taskId, SseEmitter emitter) {
        List<SseEmitter> list = emittersByTask.get(taskId);
        if (list != null) {
            list.remove(emitter);
            if (list.isEmpty()) {
                emittersByTask.remove(taskId, list);
            }
        }
    }

    public void publish(UUID taskId, String eventId, String sseEventType, String payloadJson, boolean terminal) {
        List<SseEmitter> list = emittersByTask.get(taskId);
        if (list == null || list.isEmpty()) {
            return;
        }
        for (SseEmitter emitter : list) {
            try {
                synchronized (emitter) {
                    emitter.send(SseEmitter.event()
                            .id(eventId)
                            .name(sseEventType)
                            .data(payloadJson));
                    if (terminal) {
                        emitter.complete();
                        remove(taskId, emitter);
                    }
                }
            } catch (Exception ex) {
                log.debug("Removing disconnected SSE emitter for taskId={}", taskId, ex);
                remove(taskId, emitter);
            }
        }
    }
}
