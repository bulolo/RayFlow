package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkJob;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

/** Lightweight job metadata used by the development navigation tree. */
@Data
@Builder
@io.swagger.v3.oas.annotations.media.Schema(name = "JobSummaryResponse")
public class FlinkJobSummaryResponse {
    private Long id;
    private String jobName;
    private String jobGroup;
    private String jobType;
    private String runtimeMode;
    private String submitType;
    private Integer parallelism;
    private Long clusterId;
    private String status;
    private String publishStatus;
    private String flinkJobId;
    private String description;
    private String jobTags;
    private String latestVersionName;
    private String latestVersionImagePublishStatus;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static FlinkJobSummaryResponse from(FlinkJob job) {
        return FlinkJobSummaryResponse.builder()
                .id(job.getId())
                .jobName(job.getJobName())
                .jobGroup(job.getJobGroup())
                .jobType(job.getJobType())
                .runtimeMode(job.getRuntimeMode())
                .submitType(job.getSubmitType())
                .parallelism(job.getParallelism())
                .clusterId(job.getClusterId())
                .status(job.getStatus())
                .publishStatus(job.getPublishStatus())
                .flinkJobId(job.getFlinkJobId())
                .description(job.getDescription())
                .jobTags(job.getJobTags())
                .latestVersionName(job.getLatestVersionName())
                .latestVersionImagePublishStatus(job.getLatestVersionImagePublishStatus())
                .createdAt(job.getCreatedAt())
                .updatedAt(job.getUpdatedAt())
                .build();
    }
}
