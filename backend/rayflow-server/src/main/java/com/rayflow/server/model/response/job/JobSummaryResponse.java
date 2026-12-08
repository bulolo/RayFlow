package com.rayflow.server.model.response.job;

import com.rayflow.server.model.entity.Job;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/** Lightweight job metadata used by the development navigation tree. */
@Data
@Builder
@io.swagger.v3.oas.annotations.media.Schema(name = "JobSummaryResponse")
public class JobSummaryResponse {
    private Long id;
    private String jobName;
    private String jobGroup;
    private String jobType;
    private String runtimeMode;
    private String submitType;
    private Integer parallelism;
    private Long clusterId;
    private Long serverConnectionId;
    private Long starrocksConnectionId;
    private Long dataSourceConnectionId;
    private String status;
    private String publishStatus;
    private String flinkJobId;
    private String description;
    private String jobTags;
    private String latestVersionName;
    private String latestVersionImagePublishStatus;
    private Long createdBy;
    private String creatorName;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private List<String> schedulerWorkflowNames;
    private List<String> lineageSources;
    private List<String> lineageTargets;

    public static JobSummaryResponse from(Job job) {
        return JobSummaryResponse.builder()
                .id(job.getId())
                .jobName(job.getJobName())
                .jobGroup(job.getJobGroup())
                .jobType(job.getJobType())
                .runtimeMode(job.getRuntimeMode())
                .submitType(job.getSubmitType())
                .parallelism(job.getParallelism())
                .clusterId(job.getClusterId())
                .serverConnectionId(job.getServerConnectionId())
                .starrocksConnectionId(job.getStarrocksConnectionId())
                .dataSourceConnectionId(job.getDataSourceConnectionId())
                .status(job.getStatus())
                .publishStatus(job.getPublishStatus())
                .flinkJobId(job.getFlinkJobId())
                .description(job.getDescription())
                .jobTags(job.getJobTags())
                .latestVersionName(job.getLatestVersionName())
                .latestVersionImagePublishStatus(job.getLatestVersionImagePublishStatus())
                .createdBy(job.getCreatedBy())
                .creatorName(job.getCreatorName())
                .createdAt(job.getCreatedAt())
                .updatedAt(job.getUpdatedAt())
                .schedulerWorkflowNames(job.getSchedulerWorkflowNames())
                .lineageSources(job.getLineageSources())
                .lineageTargets(job.getLineageTargets())
                .build();
    }
}
