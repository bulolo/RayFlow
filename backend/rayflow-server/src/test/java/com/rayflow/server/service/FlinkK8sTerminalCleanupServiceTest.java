package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.junit.jupiter.api.Test;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkK8sTerminalCleanupServiceTest {

    @Test
    void deletesClaimedApplicationDeploymentAndMarksSuccess() {
        FlinkJobExecutionService executionService = mock(FlinkJobExecutionService.class);
        FlinkClusterService clusterService = mock(FlinkClusterService.class);
        K8sOperatorApplicationSubmitter submitter = mock(K8sOperatorApplicationSubmitter.class);
        FlinkK8sTerminalCleanupService service =
                new FlinkK8sTerminalCleanupService(executionService, clusterService, submitter, new ObjectMapper());
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("application");
        when(clusterService.getById(3L)).thenReturn(cluster);

        FlinkJobExecution execution = execution(8L, 3L, "batch-j9-e8", 1);
        service.cleanupClaimedExecution(execution);

        verify(submitter).cancel(cluster, "batch-j9-e8");
        verify(executionService).saveOperatorStatusSnapshot(8L, "null");
        verify(executionService).markCleanupSucceeded(8L);
    }

    @Test
    void recordsFailureForRetryWhenCleanupCannotRun() {
        FlinkJobExecutionService executionService = mock(FlinkJobExecutionService.class);
        FlinkK8sTerminalCleanupService service = new FlinkK8sTerminalCleanupService(
                executionService,
                mock(FlinkClusterService.class),
                mock(K8sOperatorApplicationSubmitter.class),
                new ObjectMapper());

        service.cleanupClaimedExecution(execution(9L, null, "batch-j9-e9", 2));

        verify(executionService).markCleanupFailed(
                9L, 2, "终态执行缺少 runtimeClusterId 或 FlinkDeployment 名称");
    }

    private static FlinkJobExecution execution(Long id, Long clusterId, String deploymentName, int attempts) {
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(id);
        execution.setRuntimeClusterId(clusterId);
        execution.setK8sDeploymentName(deploymentName);
        execution.setCleanupAttempts(attempts);
        return execution;
    }
}
