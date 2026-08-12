package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobServiceTenantTest {

    @Test
    void tenantLookupDoesNotRequireRequestTenantContext() {
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        FlinkJobService service = new FlinkJobService(
                mock(FlinkClusterService.class),
                tenantAccessService,
                mock(K8sOperatorApplicationSubmitter.class),
                mock(FlinkJobExecutionService.class),
                mock(FlinkJobStatusSyncService.class),
                versionMapper,
                mock(FlinkJobVersionService.class),
                mock(SystemDefaultsService.class),
                mock(ImageRegistryConfigService.class),
                mock(NotificationChannelService.class),
                mock(UserService.class),
                mock(FlinkJobDependencyValidator.class),
                mock(SchedulerWorkflowMapper.class),
                mock(SchedulerWorkflowNodeMapper.class),
                new ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", jobMapper);
        FlinkJob job = new FlinkJob();
        job.setId(7L);
        job.setTenantId(3L);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(versionMapper.selectLatestSummaries(3L, List.of(7L))).thenReturn(List.of());

        FlinkJob result = service.getRequiredForTenant(7L, 3L);

        assertSame(job, result);
        verify(versionMapper).selectLatestSummaries(3L, List.of(7L));
        verify(tenantAccessService, never()).requireCurrentTenantId();
    }
}
