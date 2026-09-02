package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkJobBaseline;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class FlinkJobBaselineResponse {
    private Long id;
    private String baselineName;
    private String sourceFileName;
    private Integer schemaVersion;
    private String snapshotHash;
    private Integer jobCount;
    private String status;
    private Long createdBy;
    private LocalDateTime createdAt;

    public static FlinkJobBaselineResponse from(FlinkJobBaseline baseline) {
        return FlinkJobBaselineResponse.builder()
                .id(baseline.getId())
                .baselineName(baseline.getBaselineName())
                .sourceFileName(baseline.getSourceFileName())
                .schemaVersion(baseline.getSchemaVersion())
                .snapshotHash(baseline.getSnapshotHash())
                .jobCount(baseline.getJobCount())
                .status(baseline.getStatus())
                .createdBy(baseline.getCreatedBy())
                .createdAt(baseline.getCreatedAt())
                .build();
    }
}
