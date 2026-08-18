package com.rayflow.flink.sqlrunner;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.flink.types.Row;
import org.apache.flink.types.RowKind;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.LinkedHashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

class PreviewCollectSinkTest {

    @Test
    void keepsOnlyLatestKeyedRowsWithinPreviewLimit() throws Exception {
        PreviewCollectSink<Row> sink = sink(2, List.of(0));

        sink.invoke(Row.ofKind(RowKind.INSERT, 1L, "one"), null);
        sink.invoke(Row.ofKind(RowKind.INSERT, 2L, "two"), null);
        sink.invoke(Row.ofKind(RowKind.INSERT, 3L, "three"), null);
        sink.invoke(Row.ofKind(RowKind.UPDATE_AFTER, 2L, "two-updated"), null);

        List<Map<String, Object>> rows = rows(sink);
        assertEquals(2, rows.size());
        assertEquals(List.of(3L, 2L), rows.stream().map(row -> row.get("id")).toList());
        assertEquals("two-updated", rows.get(1).get("name"));
    }

    @Test
    void appliesUpdatePairsAndDeletesToCurrentSnapshot() throws Exception {
        PreviewCollectSink<Row> sink = sink(2, List.of(0));

        sink.invoke(Row.ofKind(RowKind.INSERT, 1L, "one"), null);
        sink.invoke(Row.ofKind(RowKind.UPDATE_BEFORE, 1L, "one"), null);
        sink.invoke(Row.ofKind(RowKind.UPDATE_AFTER, 1L, "updated"), null);
        assertEquals("updated", rows(sink).get(0).get("name"));

        sink.invoke(Row.ofKind(RowKind.DELETE, 1L, "updated"), null);
        assertEquals(0, rows(sink).size());
    }

    @Test
    void keepsAllRetainedCollectionsWithinLimitForLargeStreams() throws Exception {
        PreviewCollectSink<Row> sink = sink(50, List.of(0));

        for (long id = 0; id < 10_000; id++) {
            sink.invoke(Row.ofKind(RowKind.INSERT, id, "row-" + id), null);
        }

        assertEquals(50, rows(sink).size());
        assertEquals(50, field(sink, "keyedRows", LinkedHashMap.class).size());
        assertEquals(50, field(sink, "changeLog", LinkedList.class).size());
        assertEquals(9_950L, rows(sink).get(0).get("id"));
    }

    @Test
    void refreshesValueBudgetForEveryIncomingRecord() throws Exception {
        PreviewCollectSink<Row> sink = sink(1, List.of(0));
        String longValue = "x".repeat(20_000);
        for (long id = 0; id < 70; id++) {
            sink.invoke(Row.ofKind(RowKind.INSERT, id, longValue), null);
        }

        sink.invoke(Row.ofKind(RowKind.INSERT, 100L, "short"), null);

        assertEquals("short", rows(sink).get(0).get("name"));
        assertFalse(String.valueOf(rows(sink).get(0).get("name")).contains("truncated"));
    }

    @Test
    void derivesPrimaryKeyBeforeDisplayValueTruncation() throws Exception {
        PreviewCollectSink<Row> sink = sink(2, List.of(1));
        String sharedPrefix = "p".repeat(20_000);

        sink.invoke(Row.ofKind(RowKind.INSERT, 1L, sharedPrefix + "a"), null);
        sink.invoke(Row.ofKind(RowKind.INSERT, 2L, sharedPrefix + "b"), null);

        assertEquals(2, rows(sink).size());
    }

    @Test
    void boundsAppendOnlySnapshotWithoutPrimaryKey() throws Exception {
        PreviewCollectSink<Row> sink = sink(2, List.of());

        sink.invoke(Row.ofKind(RowKind.INSERT, 1L, "one"), null);
        sink.invoke(Row.ofKind(RowKind.INSERT, 2L, "two"), null);
        sink.invoke(Row.ofKind(RowKind.INSERT, 3L, "three"), null);

        assertEquals(List.of(2L, 3L), rows(sink).stream().map(row -> row.get("id")).toList());
    }

    private static PreviewCollectSink<Row> sink(int limit, List<Integer> primaryKeyIndexes) throws Exception {
        PreviewCollectSink<Row> sink = new PreviewCollectSink<>(
                limit,
                "TABLE",
                List.of(new PreviewResultColumn("id", "BIGINT"), new PreviewResultColumn("name", "STRING")),
                primaryKeyIndexes,
                null,
                null,
                null
        );
        setField(sink, "objectMapper", new ObjectMapper());
        setField(sink, "accumulator", new PreviewResultAccumulator());
        return sink;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> rows(PreviewCollectSink<Row> sink) throws Exception {
        Field field = PreviewCollectSink.class.getDeclaredField("rows");
        field.setAccessible(true);
        return (List<Map<String, Object>>) field.get(sink);
    }

    private static void setField(Object target, String name, Object value) throws Exception {
        Field field = PreviewCollectSink.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }

    @SuppressWarnings("unchecked")
    private static <T> T field(Object target, String name, Class<T> type) throws Exception {
        Field field = PreviewCollectSink.class.getDeclaredField(name);
        field.setAccessible(true);
        return (T) field.get(target);
    }
}
