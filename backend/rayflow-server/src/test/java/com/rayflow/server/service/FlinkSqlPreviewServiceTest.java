package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.request.flink.FlinkSqlPreviewRequest;
import com.rayflow.common.exception.BusinessException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class FlinkSqlPreviewServiceTest {

    @Test
    void rejectsSqlModeThatWouldBypassBatchTimeout() {
        var request = new FlinkSqlPreviewRequest();
        request.setRuntimeMode("STREAMING");
        request.setSql("SET 'execution.runtime-mode' = 'BATCH'; SELECT 1");
        assertThatThrownBy(() -> FlinkSqlPreviewService.validatePreviewRuntimeMode(request))
                .isInstanceOf(BusinessException.class);
        request.setRuntimeMode("BATCH");
        FlinkSqlPreviewService.validatePreviewRuntimeMode(request);
    }

    @Test
    void usesLastRuntimeSetAndIgnoresCommentedSettings() {
        var request = new FlinkSqlPreviewRequest();
        request.setRuntimeMode("STREAMING");
        request.setSql("SET 'execution.runtime-mode' = 'BATCH'; SET 'execution.runtime-mode' = 'STREAMING'; -- SET 'execution.runtime-mode' = 'BATCH';\nSELECT 1");
        FlinkSqlPreviewService.validatePreviewRuntimeMode(request);
    }


    @Test
    void parsesPreviewResultFromFlinkAccumulator() {
        String payload = """
                {"previewType":"TABLE","columns":[{"name":"id","type":"INT"}],"data":[{"id":1}],"truncated":false}
                """;
        Map<String, Object> response = Map.of(
                "user-task-accumulators", List.of(Map.of(
                        "name", "rayflow.preview.result",
                        "type", "com.rayflow.flink.sqlrunner.PreviewResultAccumulator",
                        "value", payload
                ))
        );

        FlinkSqlPreviewResponse result = FlinkSqlPreviewService.parsePreviewAccumulator(response, new ObjectMapper());

        assertThat(result).isNotNull();
        assertThat(result.getPreviewType()).isEqualTo("TABLE");
        assertThat(result.getData()).containsExactly(Map.of("id", 1));
        assertThat(result.getColumns()).extracting(FlinkSqlPreviewResponse.ColumnInfo::getName).containsExactly("id");
        assertThat(result.getTruncated()).isFalse();
    }

    @Test
    void returnsNullWhenPreviewAccumulatorIsMissing() {
        assertThat(FlinkSqlPreviewService.parsePreviewAccumulator(Map.of(), new ObjectMapper())).isNull();
    }
}
