package com.rayflow.server.model.response.scheduler;

import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.request.scheduler.SchedulerResultAssertionRequest;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SchedulerNodeResponse {

    private static final ObjectMapper JSON = new ObjectMapper();

    private Long id;
    private String nodeKey;
    private String nodeType;
    private Long jobId;
    private Long serverConnectionId;
    private Long starRocksConnectionId;
    private String sql;
    private String executionMode;
    private List<SchedulerResultAssertionRequest> resultAssertions;
    private String assertionLogic;
    private String serverConnectionName;
    private String shellScript;
    private String shellWorkingDirectory;
    private String jobName;
    private String jobType;
    private String jobRuntimeMode;
    private String jobPublishStatus;
    private String jobLatestVersion;
    private String jobLatestVersionImagePublishStatus;
    private Integer maxRetries;
    private Integer retryInterval;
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
                .starRocksConnectionId(node.getStarRocksConnectionId())
                .sql(node.getSql())
                .executionMode(node.getExecutionMode() == null ? "CHECK" : node.getExecutionMode())
                .resultAssertions(parseAssertions(node.getResultAssertions(), node.getExecutionMode()))
                .assertionLogic(node.getAssertionLogic())
                .shellScript(node.getShellScript())
                .shellWorkingDirectory(node.getShellWorkingDirectory())
                .jobName(node.getJobName())
                .jobType(node.getJobType())
                .maxRetries(node.getMaxRetries())
                .retryInterval(node.getRetryInterval())
                .timeoutMinutes(node.getTimeoutMinutes())
                .onTimeout(node.getOnTimeout())
                .executionEnabled(node.getExecutionEnabled())
                .positionX(node.getPositionX())
                .positionY(node.getPositionY())
                .build();
    }

    private static List<SchedulerResultAssertionRequest> parseAssertions(String json, String executionMode) {
        if (json == null || json.isBlank()) {
            if (executionMode != null && !"CHECK".equals(executionMode)) return null;
            SchedulerResultAssertionRequest fallback = new SchedulerResultAssertionRequest();
            fallback.setTarget("ROW_COUNT");
            fallback.setOperator("EQ");
            fallback.setExpectedValue("0");
            return List.of(fallback);
        }
        try {
            return JSON.readValue(json, new TypeReference<>() {});
        } catch (Exception ignored) {
            return List.of();
        }
    }
}
