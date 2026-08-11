package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobStatusWatcherTest {

    @Test
    void delegatesEachActiveJobToTenantScopedReconciliation() {
        FlinkJobMapper mapper = mock(FlinkJobMapper.class);
        FlinkJobStatusSyncService syncService = mock(FlinkJobStatusSyncService.class);
        RayflowFlinkProperties properties = new RayflowFlinkProperties(
                1, "", 1000, 1000, 1000, "",
                new RayflowFlinkProperties.SqlGateway(1000, 1000, 1000),
                new RayflowFlinkProperties.Watcher(60),
                new RayflowFlinkProperties.K8sCleanup(300, 300, 60, 15000, 10000),
                new RayflowFlinkProperties.BuiltinRuntime("", "", "2.2.1", "flink:2.2.1"));

        FlinkJob first = activeJob(1L, 10L);
        FlinkJob second = activeJob(2L, 20L);
        when(mapper.selectList(any())).thenReturn(List.of(first, second), List.of());

        FlinkJobStatusWatcher watcher = new FlinkJobStatusWatcher(mapper, syncService, properties);
        watcher.start();
        try {
            watcher.doWatch();
        } finally {
            watcher.stop();
        }

        verify(syncService).syncJobStatusForTenant(first, 10L);
        verify(syncService).syncJobStatusForTenant(second, 20L);
    }

    private static FlinkJob activeJob(Long id, Long tenantId) {
        FlinkJob job = new FlinkJob();
        job.setId(id);
        job.setTenantId(tenantId);
        job.setClusterId(100L + id);
        return job;
    }
}
