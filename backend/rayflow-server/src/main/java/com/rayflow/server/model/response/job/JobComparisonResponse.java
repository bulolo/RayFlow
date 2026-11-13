package com.rayflow.server.model.response.job;

import lombok.Builder;
import lombok.Data;

import java.util.List;
import java.util.Map;

// Preserve the published OpenAPI model name for existing SDK consumers.
@io.swagger.v3.oas.annotations.media.Schema(name = "FlinkJobComparisonResponse")
@Data
@Builder
public class JobComparisonResponse {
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
        private String localJobConfig;
        private String productionJobConfig;
        private Integer localParallelism;
        private Integer productionParallelism;
        private String localFlinkConfig;
        private String productionFlinkConfig;
        private String localFlinkResources;
        private String productionFlinkResources;
        private String localRuntimeMode;
        private String productionRuntimeMode;
        private String localExecutionMode;
        private String productionExecutionMode;
    }
}
