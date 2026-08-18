package com.rayflow.flink.sqlrunner;

import org.apache.flink.table.catalog.ResolvedSchema;
import org.apache.flink.table.catalog.Column;
import org.apache.flink.table.connector.ChangelogMode;
import org.apache.flink.table.connector.sink.DynamicTableSink;
import org.apache.flink.table.connector.sink.legacy.SinkFunctionProvider;
import org.apache.flink.table.types.DataType;
import org.apache.flink.table.data.RowData;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

final class PreviewDynamicTableSink implements DynamicTableSink {

    private final ResolvedSchema schema;
    private final int limit;
    private final String previewType;
    private final String callbackUrl;
    private final String callbackToken;

    PreviewDynamicTableSink(ResolvedSchema schema, int limit, String previewType, String callbackUrl,
                            String callbackToken) {
        this.schema = schema;
        this.limit = limit;
        this.previewType = previewType;
        this.callbackUrl = callbackUrl;
        this.callbackToken = callbackToken;
    }

    @Override
    public ChangelogMode getChangelogMode(ChangelogMode requestedMode) {
        return requestedMode;
    }

    @Override
    public SinkRuntimeProvider getSinkRuntimeProvider(Context context) {
        DataType consumedType = schema.toPhysicalRowDataType();
        DataStructureConverter converter = context.createDataStructureConverter(
                consumedType.bridgedTo(org.apache.flink.types.Row.class)
        );
        List<PreviewResultColumn> columns = new ArrayList<>();
        for (Column column : schema.getColumns()) {
            if (column.isPhysical()) {
                columns.add(new PreviewResultColumn(column.getName(), String.valueOf(column.getDataType())));
            }
        }
        Map<String, Integer> columnIndexes = IntStream.range(0, columns.size())
                .boxed()
                .collect(java.util.stream.Collectors.toMap(i -> columns.get(i).getName(), i -> i));
        List<Integer> primaryKeyIndexes = schema.getPrimaryKey()
                .map(key -> key.getColumns().stream().map(columnIndexes::get).filter(java.util.Objects::nonNull).toList())
                .orElseGet(List::of);
        return SinkFunctionProvider.of(
                new PreviewCollectSink<RowData>(limit, previewType, columns, primaryKeyIndexes, converter,
                        callbackUrl, callbackToken),
                1
        );
    }

    @Override
    public DynamicTableSink copy() {
        return new PreviewDynamicTableSink(schema, limit, previewType, callbackUrl, callbackToken);
    }

    @Override
    public String asSummaryString() {
        return "RayFlow Preview Sink";
    }
}
