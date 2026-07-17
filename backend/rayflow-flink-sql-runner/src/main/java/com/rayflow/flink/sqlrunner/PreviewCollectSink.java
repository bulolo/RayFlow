package com.rayflow.flink.sqlrunner;

import org.apache.flink.api.connector.sink2.Sink;
import org.apache.flink.api.connector.sink2.SinkWriter;
import org.apache.flink.api.connector.sink2.WriterInitContext;
import org.apache.flink.types.Row;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

final class PreviewCollectSink implements Sink<Row> {

    private final String callbackUrl;
    private final String callbackToken;
    private final int limit;
    private final String previewType;
    private final List<PreviewResultColumn> columns;

    PreviewCollectSink(String callbackUrl, String callbackToken, int limit, String previewType, List<PreviewResultColumn> columns) {
        this.callbackUrl = callbackUrl;
        this.callbackToken = callbackToken;
        this.limit = limit;
        this.previewType = previewType;
        this.columns = columns;
    }

    @Override
    public SinkWriter<Row> createWriter(WriterInitContext context) {
        return new PreviewCollectSinkWriter(callbackUrl, callbackToken, limit, previewType, columns);
    }

    private static final class PreviewCollectSinkWriter implements SinkWriter<Row> {

        private final String callbackUrl;
        private final String callbackToken;
        private final int limit;
        private final String previewType;
        private final List<PreviewResultColumn> columns;
        private final PreviewResultCallbackClient callbackClient;
        private final List<Map<String, Object>> rows = new ArrayList<>();

        private boolean truncated;
        private boolean reported;

        private PreviewCollectSinkWriter(
                String callbackUrl,
                String callbackToken,
                int limit,
                String previewType,
                List<PreviewResultColumn> columns
        ) {
            this.callbackUrl = callbackUrl;
            this.callbackToken = callbackToken;
            this.limit = limit;
            this.previewType = previewType;
            this.columns = columns;
            this.callbackClient = new PreviewResultCallbackClient();
        }

        @Override
        public void write(Row value, Context context) {
            if (rows.size() >= limit) {
                truncated = true;
                return;
            }
            Map<String, Object> record = new LinkedHashMap<>();
            for (int i = 0; i < columns.size(); i++) {
                Object field = i < value.getArity() ? value.getField(i) : null;
                record.put(columns.get(i).getName(), normalizeValue(field));
            }
            rows.add(record);
        }

        @Override
        public void flush(boolean endOfInput) {
            if (endOfInput) {
                reportOnce();
            }
        }

        @Override
        public void close() throws IOException {
            reportOnce();
        }

        private void reportOnce() {
            if (reported) {
                return;
            }
            reported = true;
            callbackClient.reportSuccess(callbackUrl, callbackToken, rows, columns, truncated, previewType);
        }

        private Object normalizeValue(Object value) {
            if (value == null) {
                return null;
            }
            if (value instanceof Number || value instanceof Boolean || value instanceof CharSequence) {
                return value;
            }
            return value.toString();
        }
    }
}
