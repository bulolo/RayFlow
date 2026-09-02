package com.rayflow.server.model.response.flink;

import lombok.Builder;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
@Builder
public class FlinkJobComparisonResponse {
    private FlinkJobBaselineResponse baseline;
    private Map<String, Long> counts;
    private List<ComparisonItem> items;

    @Data
    @Builder
    public static class ComparisonItem {
        private String key;
        private String status;
        private Long localJobId;
        private String jobName;
        private String jobGroup;
        private String localSql;
        private String productionSql;
    }
}
