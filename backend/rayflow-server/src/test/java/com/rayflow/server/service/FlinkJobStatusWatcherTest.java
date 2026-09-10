package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobStatusWatcherTest {

    @Test
    void delegatesEachActiveJobToTenantScopedReconciliation() {
        JobMapper mapper = mock(JobMapper.class);
        JobStatusSyncService syncService = mock(JobStatusSyncService.class);
        RayflowFlinkProperties properties = new RayflowFlinkProperties(
                1, "", 1000, 1000, 1000, "",
                new RayflowFlinkProperties.SqlGateway(1000, 1000, 1000),
                new RayflowFlinkProperties.Watcher(60),
                new RayflowFlinkProperties.K8sCleanup(300, 300, 60, 15000, 10000),
                new RayflowFlinkProperties.BuiltinRuntime("", "", "2.2.1", "flink:2.2.1"));

        Job first = activeJob(1L, 10L);
        Job second = activeJob(2L, 20L);
        when(mapper.selectList(any())).thenReturn(List.of(first, second), List.of());

        FlinkJobStatusWatcher watcher = new FlinkJobStatusWatcher(mapper, syncService, mock(FlinkSavepointService.class), properties);
        watcher.start();
        try {
            watcher.doWatch();
        } finally {
            watcher.stop();
        }

        verify(syncService).syncJobStatusForTenant(first, 10L);
        verify(syncService).syncJobStatusForTenant(second, 20L);
    }

    private static Job activeJob(Long id, Long tenantId) {
        Job job = new Job();
        job.setId(id);
        job.setTenantId(tenantId);
        job.setClusterId(100L + id);
        return job;
    }
}
