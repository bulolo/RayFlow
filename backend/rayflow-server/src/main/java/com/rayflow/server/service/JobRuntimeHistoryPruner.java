package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

@Slf4j
@Service
@RequiredArgsConstructor
public class JobRuntimeHistoryPruner {

    private final JobExecutionService jobExecutionService;
    private final JobVersionService jobVersionService;
    private final SystemDefaultsService systemDefaultsService;
    private final FlinkClusterService flinkClusterService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;

    public void prune(Long jobId, Long tenantId) {
        var prunedExecutions = jobExecutionService.listPrunableByJob(
                jobId, tenantId, systemDefaultsService.jobExecutionRetention(tenantId));
        boolean removedExecution = jobExecutionService.hardDeletePreviouslyHiddenTerminal(jobId, tenantId);
        for (JobExecution execution : prunedExecutions) {
            if (!FlinkExecutionStatus.isTerminal(execution.getStatus())) {
                log.warn("Preserving non-terminal execution returned as a prune candidate: executionId={}, status={}",
                        execution.getId(), execution.getStatus());
                continue;
            }
            if (cleanupK8sDeployment(execution, tenantId)
                    && jobExecutionService.hardDeleteTerminal(execution.getId(), jobId, tenantId)) {
                removedExecution = true;
            }
        }
        if (removedExecution) {
            jobVersionService.pruneByRetention(jobId, tenantId);
        }
    }

    private boolean cleanupK8sDeployment(JobExecution execution, Long tenantId) {
        if (!StringUtils.hasText(execution.getK8sDeploymentName())) {
            return true;
        }
        Long clusterId = jobExecutionService.resolveRuntimeClusterId(execution, null);
        if (clusterId == null) {
            log.warn("Preserving pruned execution without runtime cluster: executionId={}", execution.getId());
            return false;
        }
        try {
            FlinkCluster executionCluster = flinkClusterService.getRequiredForTenant(clusterId, tenantId);
            if (FlinkK8sMode.isApplication(executionCluster)) {
                k8sOperatorApplicationSubmitter.cancel(executionCluster, execution.getK8sDeploymentName());
            }
            return true;
        } catch (Exception e) {
            log.warn("Failed to cleanup pruned K8s execution: executionId={}", execution.getId(), e);
            return false;
        }
    }
}
