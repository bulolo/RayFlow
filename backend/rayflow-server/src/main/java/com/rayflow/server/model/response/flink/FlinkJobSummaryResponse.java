package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkJob;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

/** Lightweight job metadata used by the development navigation tree. */
@Data
@Builder
public class FlinkJobSummaryResponse {
    private Long id;
    private String jobName;
    private String jobGroup;
    private String jobType;
    private String runtimeMode;
    private Long clusterId;
    private String status;
    private String publishStatus;
    private String latestVersionName;
    private LocalDateTime updatedAt;

    public static FlinkJobSummaryResponse from(FlinkJob job) {
        return FlinkJobSummaryResponse.builder()
                .id(job.getId())
                .jobName(job.getJobName())
                .jobGroup(job.getJobGroup())
                .jobType(job.getJobType())
                .runtimeMode(job.getRuntimeMode())
                .clusterId(job.getClusterId())
                .status(job.getStatus())
                .publishStatus(job.getPublishStatus())
                .latestVersionName(job.getLatestVersionName())
                .updatedAt(job.getUpdatedAt())
                .build();
    }
}
