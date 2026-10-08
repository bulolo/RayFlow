package com.rayflow.server.service;

import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobRuntimeHistoryPrunerTest {

    private final JobExecutionService jobExecutionService = mock(JobExecutionService.class);
    private final JobVersionService jobVersionService = mock(JobVersionService.class);
    private final SystemDefaultsService systemDefaultsService = mock(SystemDefaultsService.class);
    private final FlinkClusterService flinkClusterService = mock(FlinkClusterService.class);
    private final K8sOperatorApplicationSubmitter submitter = mock(K8sOperatorApplicationSubmitter.class);
    private final JobRuntimeHistoryPruner pruner = new JobRuntimeHistoryPruner(
            jobExecutionService, jobVersionService, systemDefaultsService, flinkClusterService, submitter);

    @Test
    void doesNotCleanUpOrDeleteAnActiveExecutionReturnedAsCandidate() {
        JobExecution activeExecution = new JobExecution();
        activeExecution.setId(12L);
        activeExecution.setStatus("RUNNING");
        activeExecution.setK8sDeploymentName("orders-j7-e12");
        when(jobExecutionService.listPrunableByJob(7L, 3L, 0)).thenReturn(List.of(activeExecution));

        pruner.prune(7L, 3L);

        verify(flinkClusterService, never()).getRequiredForTenant(9L, 3L);
        verify(submitter, never()).cancel(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString());
        verify(jobExecutionService, never()).hardDeleteTerminal(12L, 7L, 3L);
        verify(jobVersionService, never()).pruneByRetention(7L, 3L);
    }
}
