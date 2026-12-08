package com.rayflow.server.model.response.scheduler;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SchedulerNodeResponse {

    private Long id;
    private String nodeKey;
    private String nodeType;

    public void setNodeType(String nodeType) {
        this.nodeType = JobTypeCompatibility.normalizeType(nodeType);
    }
    private Long jobId;
    private Long serverConnectionId;
    private String serverConnectionName;
    private String shellScript;
    private String shellWorkingDirectory;
    @JsonProperty("starrocksConnectionName")
    private String databaseConnectionName;
    private String jobName;
    private String jobType;

    public void setJobType(String jobType) {
        this.jobType = JobTypeCompatibility.normalizeType(jobType);
    }
    private String jobRuntimeMode;
    private String jobRuntimeName;
    private String jobPublishStatus;
    private String jobLatestVersion;
    private String jobLatestVersionImagePublishStatus;
    private Integer maxRetries;
    private Integer retryInterval;
    private Integer startDelaySeconds;
    private Integer downstreamDelaySeconds;
    private Integer timeoutMinutes;
    private String onTimeout;
    private Boolean executionEnabled;
    private Integer positionX;
    private Integer positionY;

    public static SchedulerNodeResponse from(SchedulerWorkflowNode node) {
        return SchedulerNodeResponse.builder()
                .id(node.getId())
                .nodeKey(node.getNodeKey())
                .nodeType(node.getNodeType())
                .jobId(node.getJobId())
                .serverConnectionId(node.getServerConnectionId())
                .shellScript(node.getShellScript())
                .shellWorkingDirectory(node.getShellWorkingDirectory())
                .jobName(node.getJobName())
                .jobType(node.getJobType())
                .maxRetries(node.getMaxRetries())
                .retryInterval(node.getRetryInterval())
                .startDelaySeconds(node.getStartDelaySeconds())
                .downstreamDelaySeconds(node.getDownstreamDelaySeconds())
                .timeoutMinutes(node.getTimeoutMinutes())
                .onTimeout(node.getOnTimeout())
                .executionEnabled(node.getExecutionEnabled())
                .positionX(node.getPositionX())
                .positionY(node.getPositionY())
                .build();
    }

}
