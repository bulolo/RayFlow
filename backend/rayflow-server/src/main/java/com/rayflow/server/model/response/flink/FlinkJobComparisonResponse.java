package com.rayflow.server.model.response.flink;

import lombok.Builder;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
@Builder
public class FlinkJobComparisonResponse {
    private FlinkJobBaselineResponse baseline;
    private String localWorkspaceName;
    private String productionWorkspaceName;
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
        private String localJobType;
        private String productionJobType;
        private List<String> differences;
        private String localSql;
        private String productionSql;
        private String localJarConfig;
        private String productionJarConfig;
        private Integer localParallelism;
        private Integer productionParallelism;
        private String localFlinkConfig;
        private String productionFlinkConfig;
        private String localFlinkResources;
        private String productionFlinkResources;
        private String localExecutionMode;
        private String productionExecutionMode;
    }
}
