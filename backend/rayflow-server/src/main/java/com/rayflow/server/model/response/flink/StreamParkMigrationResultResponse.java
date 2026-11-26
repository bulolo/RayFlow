package com.rayflow.server.model.response.flink;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class StreamParkMigrationResultResponse {
    private int migratedCount;
    private List<String> jobNames;
    private List<StreamParkMigrationTarget> targets;
    private String legacyWarehouseSource;
    private String legacyWarehouseTarget;

    public record StreamParkMigrationTarget(String jobName, Long clusterId, String clusterName, boolean overwritesExisting) {}
}
