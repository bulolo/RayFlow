package com.rayflow.flink.sqlrunner;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.flink.api.common.functions.OpenContext;
import org.apache.flink.streaming.api.functions.sink.legacy.RichSinkFunction;
import org.apache.flink.table.connector.RuntimeConverter;
import org.apache.flink.table.connector.sink.DynamicTableSink;
import org.apache.flink.types.Row;

import java.lang.reflect.Array;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

final class PreviewCollectSink<T> extends RichSinkFunction<T> {

    private static final int MAX_RESULT_VALUE_UNITS = 1_000_000;
    private static final int MAX_CELL_TEXT_LENGTH = 16_384;
    private static final int MAX_COLLECTION_ITEMS = 256;
    private static final int MAX_NESTING_DEPTH = 8;
    private static final String TRUNCATED_VALUE = "... [truncated by RayFlow]";
    private static final long PUBLISH_INTERVAL_MS = 200;

    private final int limit;
    private final String previewType;
    private final List<PreviewResultColumn> columns;
    private final List<Integer> primaryKeyIndexes;
    private final DynamicTableSink.DataStructureConverter converter;
    private final String callbackUrl;
    private final String callbackToken;
    private final List<Map<String, Object>> rows = new ArrayList<>();
    private final LinkedList<Map<String, Object>> changeLog = new LinkedList<>();
    private final LinkedHashMap<String, Map<String, Object>> keyedRows = new LinkedHashMap<>();

    private transient ObjectMapper objectMapper;
    private transient PreviewResultAccumulator accumulator;
    private transient PreviewResultCallbackClient publisher;
    private boolean truncated;
    private long sequence;
    private int currentRecordValueUnits;
    private transient long lastPublishedAt;
    private transient boolean publishFailed;
    private transient RuntimeException asyncPublishFailure;
    private transient ScheduledExecutorService publishScheduler;
    private transient ScheduledFuture<?> pendingPublish;
    private boolean pendingRetract;

    PreviewCollectSink(int limit, String previewType, List<PreviewResultColumn> columns) {
        this(limit, previewType, columns, List.of(), null, null, null);
    }

    PreviewCollectSink(
            int limit,
            String previewType,
            List<PreviewResultColumn> columns,
            List<Integer> primaryKeyIndexes,
            DynamicTableSink.DataStructureConverter converter,
            String callbackUrl,
            String callbackToken
    ) {
        this.limit = limit;
        this.previewType = previewType;
        this.columns = columns;
        this.primaryKeyIndexes = primaryKeyIndexes;
        this.converter = converter;
        this.callbackUrl = callbackUrl;
        this.callbackToken = callbackToken;
    }

    @Override
    public void open(OpenContext openContext) {
        objectMapper = new ObjectMapper();
        accumulator = new PreviewResultAccumulator();
        getRuntimeContext().addAccumulator(PreviewResultAccumulator.NAME, accumulator);
        if (callbackUrl != null && !callbackUrl.isBlank()) {
            publisher = new PreviewResultCallbackClient(callbackUrl, callbackToken);
            publishScheduler = Executors.newSingleThreadScheduledExecutor(runnable -> {
                Thread thread = new Thread(runnable, "rayflow-preview-publisher");
                thread.setDaemon(true);
                return thread;
            });
        }
        if (converter != null) {
            converter.open(RuntimeConverter.Context.create(getRuntimeContext().getUserCodeClassLoader()));
        }
        publishResult(true);
    }

    @Override
    public synchronized void invoke(T value, Context context) {
        if (asyncPublishFailure != null) throw asyncPublishFailure;
        Row row = converter == null ? (Row) value : (Row) converter.toExternal(value);
        String primaryKey = primaryKeyIndexes.isEmpty() ? null : primaryKey(row);
        // A retained record can occur once in the snapshot and once in the
        // changelog. Give every incoming record a fresh share of the payload
        // budget so a long-running stream never exhausts a lifetime counter.
        currentRecordValueUnits = Math.max(1, MAX_RESULT_VALUE_UNITS / (2 * Math.max(limit, 1)));
        Map<String, Object> record = new LinkedHashMap<>();
        for (int i = 0; i < columns.size(); i++) {
            Object field = i < row.getArity() ? row.getField(i) : null;
            record.put(columns.get(i).getName(), normalizeValue(field, 0));
        }
        String operation = row.getKind().shortString();
        Map<String, Object> event = new LinkedHashMap<>();
        event.put("__sequence", ++sequence);
        event.put("__op", operation);
        event.putAll(record);
        changeLog.add(event);
        if (changeLog.size() > limit) {
            changeLog.removeFirst();
            truncated = true;
        }

        if (!primaryKeyIndexes.isEmpty()) {
            if ("-U".equals(operation) || "-D".equals(operation)) {
                keyedRows.remove(primaryKey);
            } else {
                // Keep the current-result snapshot bounded as data arrives.
                // Removing first also moves an updated key to the newest end.
                keyedRows.remove(primaryKey);
                keyedRows.put(primaryKey, record);
                if (keyedRows.size() > limit) {
                    String oldestKey = keyedRows.keySet().iterator().next();
                    keyedRows.remove(oldestKey);
                    truncated = true;
                }
            }
            rows.clear();
            rows.addAll(keyedRows.values());
        } else if ("+I".equals(operation) || "+U".equals(operation)) {
            if (rows.size() >= limit) {
                rows.remove(0);
                truncated = true;
            }
            rows.add(record);
        } else if ("-U".equals(operation) || "-D".equals(operation)) {
            // Without a declared primary key Flink still emits the complete old
            // row for retract events, so a bounded multiset can be maintained.
            rows.remove(record);
        }
        boolean addition = "+I".equals(operation) || "+U".equals(operation);
        boolean retract = "-U".equals(operation) || "-D".equals(operation);
        boolean completesRetractPair = addition && pendingRetract;
        if (retract) pendingRetract = true;
        // Publish the first row immediately, then coalesce bursts while keeping
        // a guaranteed trailing publish for a bounded source that becomes idle.
        publishResult(completesRetractPair || sequence == 1);
        if (addition) pendingRetract = false;
    }

    @Override
    public synchronized void close() {
        if (pendingPublish != null) pendingPublish.cancel(false);
        if (publishScheduler != null) publishScheduler.shutdownNow();
        // Flink invokes close() while cleaning up a failed operator. A second
        // collector exception from cleanup is treated as a fatal TaskExecutor
        // error, so cleanup must never rethrow an earlier publish failure.
        if (!publishFailed) {
            try {
                publishResult(true);
            } catch (RuntimeException ignored) {
                // The preview job has already failed with the useful cause.
            }
        }
        if (publisher != null) {
            try {
                publisher.close();
            } catch (RuntimeException ignored) {
                // Closing the preview transport must not terminate TaskExecutor.
            }
        }
    }

    private synchronized void publishResult(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && now - lastPublishedAt < PUBLISH_INTERVAL_MS) {
            schedulePendingPublish(PUBLISH_INTERVAL_MS - (now - lastPublishedAt));
            return;
        }
        final String payload;
        try {
            payload = objectMapper.writeValueAsString(Map.of(
                    "previewType", previewType == null ? "TABLE" : previewType,
                    "columns", columns,
                    "data", rows,
                    "changeLog", changeLog,
                    "eventCount", sequence,
                    "truncated", truncated
            ));
        } catch (Exception e) {
            throw new RuntimeException("Failed to serialize preview result", e);
        }
        accumulator.add(payload);
        if (publisher != null) {
            try {
                publisher.publish(payload);
            } catch (RuntimeException e) {
                publishFailed = true;
                throw new RuntimeException(
                        "Failed to publish preview result to RayFlow Collector " + callbackUrl,
                        e
                );
            }
        }
        lastPublishedAt = now;
    }

    private void schedulePendingPublish(long delayMs) {
        if (publishScheduler == null || publishScheduler.isShutdown()
                || (pendingPublish != null && !pendingPublish.isDone())) {
            return;
        }
        pendingPublish = publishScheduler.schedule(() -> {
            synchronized (PreviewCollectSink.this) {
                pendingPublish = null;
                if (publishFailed) return;
                try {
                    publishResult(true);
                } catch (RuntimeException e) {
                    asyncPublishFailure = e;
                }
            }
        }, Math.max(delayMs, 1), TimeUnit.MILLISECONDS);
    }

    private String primaryKey(Row row) {
        StringBuilder key = new StringBuilder();
        for (int index : primaryKeyIndexes) {
            Object value = index < row.getArity() ? row.getField(index) : null;
            try {
                String encoded = objectMapper.writeValueAsString(value);
                key.append(encoded.length()).append(':').append(encoded);
            } catch (Exception e) {
                throw new RuntimeException("Failed to encode preview primary key", e);
            }
        }
        return key.toString();
    }

    private Object normalizeValue(Object value, int depth) {
        if (value == null) {
            return null;
        }
        if (currentRecordValueUnits <= 0 || depth > MAX_NESTING_DEPTH) {
            truncated = true;
            return TRUNCATED_VALUE;
        }
        if (value instanceof Number || value instanceof Boolean) {
            currentRecordValueUnits -= Math.min(String.valueOf(value).length(), currentRecordValueUnits);
            return value;
        }
        if (value instanceof CharSequence text) {
            int allowed = Math.min(Math.min(text.length(), MAX_CELL_TEXT_LENGTH), currentRecordValueUnits);
            currentRecordValueUnits -= allowed;
            if (allowed < text.length()) {
                truncated = true;
                return text.subSequence(0, allowed) + TRUNCATED_VALUE;
            }
            return value;
        }
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> normalized = new LinkedHashMap<>();
            int index = 0;
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                if (index++ >= MAX_COLLECTION_ITEMS || currentRecordValueUnits <= 0) {
                    normalized.put(TRUNCATED_VALUE, TRUNCATED_VALUE);
                    truncated = true;
                    break;
                }
                normalized.put(String.valueOf(entry.getKey()), normalizeValue(entry.getValue(), depth + 1));
            }
            return normalized;
        }
        if (value instanceof Iterable<?> iterable) {
            List<Object> normalized = new ArrayList<>();
            int index = 0;
            for (Object item : iterable) {
                if (index++ >= MAX_COLLECTION_ITEMS || currentRecordValueUnits <= 0) {
                    normalized.add(TRUNCATED_VALUE);
                    truncated = true;
                    break;
                }
                normalized.add(normalizeValue(item, depth + 1));
            }
            return normalized;
        }
        if (value.getClass().isArray()) {
            List<Object> normalized = new ArrayList<>();
            int length = Array.getLength(value);
            for (int i = 0; i < length && i < MAX_COLLECTION_ITEMS && currentRecordValueUnits > 0; i++) {
                normalized.add(normalizeValue(Array.get(value, i), depth + 1));
            }
            if (length > normalized.size()) {
                normalized.add(TRUNCATED_VALUE);
                truncated = true;
            }
            return normalized;
        }
        if (value instanceof Row row) {
            List<Object> normalized = new ArrayList<>();
            int arity = row.getArity();
            for (int i = 0; i < arity && i < MAX_COLLECTION_ITEMS && currentRecordValueUnits > 0; i++) {
                normalized.add(normalizeValue(row.getField(i), depth + 1));
            }
            if (arity > normalized.size()) {
                normalized.add(TRUNCATED_VALUE);
                truncated = true;
            }
            return normalized;
        }
        return normalizeValue(value.toString(), depth);
    }
}
