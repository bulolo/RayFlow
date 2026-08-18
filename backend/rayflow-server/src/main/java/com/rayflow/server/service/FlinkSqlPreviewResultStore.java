package com.rayflow.server.service;

import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class FlinkSqlPreviewResultStore {
    private static final long SESSION_TTL_MS = Duration.ofMinutes(10).toMillis();
    private final ConcurrentHashMap<String, Session> sessions = new ConcurrentHashMap<>();

    public String create() {
        long now = System.currentTimeMillis();
        sessions.entrySet().removeIf(entry -> entry.getValue().expireAt() <= now);
        String id = UUID.randomUUID().toString();
        sessions.put(id, new Session(null, now + SESSION_TTL_MS));
        return id;
    }

    public void update(String id, FlinkSqlPreviewResponse result) {
        sessions.computeIfPresent(id, (key, ignored) ->
                new Session(result, System.currentTimeMillis() + SESSION_TTL_MS));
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
