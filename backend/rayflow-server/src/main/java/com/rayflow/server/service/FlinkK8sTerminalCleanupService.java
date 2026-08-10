package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

@Slf4j
@Component
@RequiredArgsConstructor
public class FlinkK8sTerminalCleanupService {

    private final FlinkJobExecutionService executionService;
    private final FlinkClusterService clusterService;
    private final K8sOperatorApplicationSubmitter submitter;
    private final ObjectMapper objectMapper;

    @Scheduled(
            initialDelayString = "${rayflow.flink.k8s-cleanup.initial-delay-ms:15000}",
            fixedDelayString = "${rayflow.flink.k8s-cleanup.scan-interval-ms:10000}")
    public void cleanupDueExecutions() {
        for (FlinkJobExecution candidate : executionService.listCleanupCandidates(50)) {
            if (!executionService.claimCleanup(candidate.getId())) {
                continue;
            }
            FlinkJobExecution claimed = executionService.getCleanupTarget(candidate.getId());
            cleanupClaimedExecution(claimed);
        }
    }

    void cleanupClaimedExecution(FlinkJobExecution execution) {
        if (execution == null) {
            return;
        }
        int attempts = execution.getCleanupAttempts() == null ? 1 : execution.getCleanupAttempts();
        String deploymentName = execution.getK8sDeploymentName();
        try {
            if (execution.getRuntimeClusterId() == null || !StringUtils.hasText(deploymentName)) {
                throw new IllegalStateException("终态执行缺少 runtimeClusterId 或 FlinkDeployment 名称");
            }
            FlinkCluster cluster = clusterService.getById(execution.getRuntimeClusterId());
            if (!FlinkK8sMode.isApplication(cluster)) {
                throw new IllegalStateException("终态执行关联的运行时不是 Kubernetes Application");
            }
            captureDiagnostics(execution, cluster);
            submitter.cancel(cluster, deploymentName);
            executionService.markCleanupSucceeded(execution.getId());
            log.info("Cleaned terminal FlinkDeployment: executionId={}, deployment={}, attempts={}",
                    execution.getId(), deploymentName, attempts);
        } catch (Exception e) {
            executionService.markCleanupFailed(execution.getId(), attempts, e.getMessage());
            log.warn("Failed to clean terminal FlinkDeployment: executionId={}, deployment={}, attempts={}, error={}",
                    execution.getId(), deploymentName, attempts, e.getMessage());
        }
    }

    private void captureDiagnostics(FlinkJobExecution execution, FlinkCluster cluster) {
        String deploymentName = execution.getK8sDeploymentName();
        try {
            String snapshot = objectMapper.writeValueAsString(submitter.diagnose(
                    cluster, deploymentName, execution.getJobId()));
            executionService.saveOperatorStatusSnapshot(execution.getId(), snapshot);
        } catch (Exception e) {
            log.warn("Failed to capture terminal K8s diagnostics: executionId={}, deployment={}, error={}",
                    execution.getId(), deploymentName, e.getMessage());
        }
    }
}
