package com.rayflow.server.model.response.job;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.rayflow.server.model.entity.Job;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@io.swagger.v3.oas.annotations.media.Schema(name = "JobResponse")
public class JobResponse {

    private Long id;
    private String jobName;
    private String jobGroup;
    private String jobType;

    public void setJobType(String jobType) {
        this.jobType = JobTypeCompatibility.normalizeType(jobType);
    }
    private String runtimeMode;
    private String submitType;
    private String executionMode;

    public void setExecutionMode(String executionMode) {
        this.executionMode = JobTypeCompatibility.normalizeExecutionMode(executionMode);
    }
    private Long clusterId;
    private Long serverConnectionId;
    private Long starrocksConnectionId;
    private Long dataSourceConnectionId;
    @JsonProperty("starrocksStatementType")
    private String databaseSqlStatementType;
    @JsonProperty("starrocksResultAssertions")
    private String databaseSqlResultAssertions;
    @JsonProperty("starrocksAssertionLogic")
    private String databaseSqlAssertionLogic;
    private Long currentExecutionId;
    private String flinkJobId;
    private String k8sDeploymentName;
    private String k8sRuntimeStatus;
    private String status;
    private String publishStatus;
    private String content;
    private Boolean generateLineage;
    private String shellWorkingDirectory;
    private String mainClass;
    private String udfFunctionName;
    private String args;
    private String flinkConfig;
    private Integer parallelism;
    private String jobManagerMemory;
    private Double jobManagerCpu;
    private String taskManagerMemory;
    private Double taskManagerCpu;
    private Integer taskSlots;
    private String savepointPath;
    private String applicationImage;
    private String latestVersionName;
    private String currentRunningVersionName;
    private String latestVersionImageUri;
    private String latestVersionImagePublishStatus;
    private String latestVersionImageBuildTaskId;
    private String jarUri;
    private String dependencyRefs;
    private String description;
    private String jobTags;
    private String docUrl;
    private Long alertChannelId;
    private String alertRule;

    @io.swagger.v3.oas.annotations.media.Schema(description = "作业告警 @ 接收人，逗号分隔的渠道用户 ID 或手机号")
    private String alertRecipients;
    private Long createdBy;
    private String creatorName;
    private Long updatedBy;
    private String updaterName;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private LocalDateTime lastRunTime;
    private String lastRunName;
    private List<String> schedulerWorkflowNames;
    private List<JobWorkflowReference> schedulerWorkflowReferences;
    private List<String> lineageSources;
    private List<String> lineageTargets;

    public static JobResponse from(Job job) {
        return JobResponse.builder()
                .id(job.getId())
                .jobName(job.getJobName())
                .jobGroup(job.getJobGroup())
                .jobType(job.getJobType())
                .runtimeMode(job.getRuntimeMode())
                .submitType(job.getSubmitType())
                .executionMode(job.getExecutionMode())
                .clusterId(job.getClusterId())
                .serverConnectionId(job.getServerConnectionId())
                .starrocksConnectionId(job.getStarrocksConnectionId())
                .dataSourceConnectionId(job.getDataSourceConnectionId())
                .databaseSqlStatementType(job.getDatabaseSqlStatementType())
                .databaseSqlResultAssertions(job.getDatabaseSqlResultAssertions())
                .databaseSqlAssertionLogic(job.getDatabaseSqlAssertionLogic())
                .currentExecutionId(job.getCurrentExecutionId())
                .flinkJobId(job.getFlinkJobId())
                .k8sDeploymentName(job.getK8sDeploymentName())
                .k8sRuntimeStatus(job.getK8sRuntimeStatus())
                .status(job.getStatus())
                .publishStatus(job.getPublishStatus())
                .content(job.getContent())
                .generateLineage(job.getGenerateLineage())
                .shellWorkingDirectory(job.getShellWorkingDirectory())
                .mainClass(job.getMainClass())
                .udfFunctionName(job.getUdfFunctionName())
                .args(job.getArgs())
                .flinkConfig(job.getFlinkConfig())
                .parallelism(job.getParallelism())
                .jobManagerMemory(job.getJobManagerMemory())
                .jobManagerCpu(job.getJobManagerCpu())
                .taskManagerMemory(job.getTaskManagerMemory())
                .taskManagerCpu(job.getTaskManagerCpu())
                .taskSlots(job.getTaskSlots())
                .savepointPath(job.getSavepointPath())
                .applicationImage(job.getApplicationImage())
                .latestVersionName(job.getLatestVersionName())
                .currentRunningVersionName(job.getCurrentRunningVersionName())
                .latestVersionImageUri(job.getLatestVersionImageUri())
                .latestVersionImagePublishStatus(job.getLatestVersionImagePublishStatus())
                .latestVersionImageBuildTaskId(job.getLatestVersionImageBuildTaskId())
                .jarUri(job.getJarUri())
                .dependencyRefs(job.getDependencyRefs())
                .description(job.getDescription())
                .jobTags(job.getJobTags())
                .docUrl(job.getDocUrl())
                .alertChannelId(job.getAlertChannelId())
                .alertRule(job.getAlertRule())
                .alertRecipients(job.getAlertRecipients())
                .createdBy(job.getCreatedBy())
                .creatorName(job.getCreatorName())
                .updatedBy(job.getUpdatedBy())
                .updaterName(job.getUpdaterName())
                .createdAt(job.getCreatedAt())
                .updatedAt(job.getUpdatedAt())
                .lastRunTime(job.getLastRunTime())
                .lastRunName(job.getLastRunName())
                .schedulerWorkflowNames(job.getSchedulerWorkflowNames())
                .schedulerWorkflowReferences(job.getSchedulerWorkflowReferences())
                .lineageSources(job.getLineageSources())
                .lineageTargets(job.getLineageTargets())
                .build();
    }
}
