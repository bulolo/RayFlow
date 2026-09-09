package com.rayflow.server.service;

import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Clock;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class FlinkSqlPreviewResultStore {
    private static final long SESSION_TTL_MS = Duration.ofMinutes(10).toMillis();
    private final ConcurrentHashMap<String, Session> sessions = new ConcurrentHashMap<>();

    private final Clock clock;

    public FlinkSqlPreviewResultStore() {
        this(Clock.systemUTC());
    }

    FlinkSqlPreviewResultStore(Clock clock) {
        this.clock = clock;
    }

    public String create(long waitTimeoutMs) {
        return create(waitTimeoutMs, false);
    }

    public String create(long waitTimeoutMs, boolean streaming) {
        long now = clock.millis();
        sessions.entrySet().removeIf(entry -> entry.getValue().expireAt() <= now);
        String id = UUID.randomUUID().toString();
        sessions.put(id, new Session(null, streaming ? Long.MAX_VALUE : now + waitTimeoutMs + SESSION_TTL_MS));
        return id;
    }

    public void update(String id, FlinkSqlPreviewResponse result) {
        sessions.computeIfPresent(id, (key, ignored) ->
                new Session(result, Math.max(ignored.expireAt(), clock.millis() + SESSION_TTL_MS)));
    }

    public FlinkSqlPreviewResponse get(String id) {
        Session session = sessions.get(id);
        return session == null ? null : session.result();
    }

    public void remove(String id) {
        if (id != null) sessions.remove(id);
    }

    private record Session(FlinkSqlPreviewResponse result, long expireAt) {}
}
