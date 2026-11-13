package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.DebeziumCdcJobMapper;
import com.rayflow.server.mapper.FlinkCheckpointHistoryMapper;
import com.rayflow.server.mapper.FlinkSavepointMapper;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.mapper.JobLineageMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertEquals;
import org.mockito.ArgumentCaptor;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobServiceTenantTest {

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans = {false, true})
    void updatesDraftDefinitionWhileJobIsRunning(boolean overwrite) {
        com.baomidou.mybatisplus.core.metadata.TableInfoHelper.initTableInfo(
                new org.apache.ibatis.builder.MapperBuilderAssistant(new com.baomidou.mybatisplus.core.MybatisConfiguration(), "test"), Job.class);
        JobMapper jobMapper = mock(JobMapper.class);
        PaimonCatalogMapper catalogMapper = mock(PaimonCatalogMapper.class);
        DebeziumCdcJobMapper debeziumMapper = mock(DebeziumCdcJobMapper.class);
        FlinkClusterService clusterService = mock(FlinkClusterService.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        JobVersionService versionService = mock(JobVersionService.class);
        JobDependencyValidator dependencyValidator = mock(JobDependencyValidator.class);
        JobService service = new JobService(
                clusterService,
                tenantAccessService,
                mock(K8sOperatorApplicationSubmitter.class),
                mock(JobExecutionService.class),
                mock(JobExecutionMapper.class),
                mock(JobLineageMapper.class),
                catalogMapper,
                mock(VariableService.class),
                mock(FlinkSavepointMapper.class),
                mock(FlinkCheckpointHistoryMapper.class),
                mock(JobStatusSyncService.class),
                mock(JobVersionMapper.class),
                versionService,
                mock(SystemDefaultsService.class),
                mock(ImageRegistryConfigService.class),
                mock(NotificationChannelService.class),
                mock(UserService.class),
                dependencyValidator,
                mock(ServerConnectionService.class),
                mock(StarRocksConnectionService.class),
                mock(SchedulerWorkflowMapper.class),
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerNodeExecutionMapper.class),
                new ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", jobMapper);
        ReflectionTestUtils.setField(service, "debeziumCdcJobMapper", debeziumMapper);
        when(catalogMapper.selectList(any())).thenReturn(List.of());
        when(debeziumMapper.selectList(any())).thenReturn(List.of());

        Job existing = definition("SELECT 1");
        existing.setId(7L);
        existing.setTenantId(3L);
        existing.setStatus("RUNNING");
        existing.setFlinkJobId("runtime-job-id");
        existing.setCurrentExecutionId(11L);
        Job next = definition("SELECT 2");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(5L);
        cluster.setClusterType("standalone");
        cluster.setDeploymentMode("session");
        cluster.setFlinkVersion("2.2.1");

        when(tenantAccessService.requireCurrentTenantId()).thenReturn(3L);
        User editor = new User();
        editor.setId(19L);
        when(tenantAccessService.requireCurrentUser()).thenReturn(editor);
        when(jobMapper.selectOne(any())).thenReturn(existing);
        when(clusterService.getRequiredForTenant(5L, 3L)).thenReturn(cluster);
        when(versionService.resolvePublishStatusAfterUpdate(existing, next)).thenReturn(PublishStatus.OUTDATED.value());

        if (overwrite) service.overwriteJobDefinition(7L, next);
        else service.updateJob(7L, next);

        ArgumentCaptor<Job> captor = ArgumentCaptor.forClass(Job.class);
        if (overwrite) {
            var replacement = ArgumentCaptor.forClass(com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper.class);
            verify(jobMapper).update(captor.capture(), replacement.capture());
            org.assertj.core.api.Assertions.assertThat(replacement.getValue().getSqlSet())
                    .contains("alert_channel_id=", "dependency_refs=");
            org.assertj.core.api.Assertions.assertThat(replacement.getValue().getParamNameValuePairs().values())
                    .containsNull();
        } else verify(jobMapper).updateById(captor.capture());
        assertEquals("SELECT 2", captor.getValue().getContent());
        assertEquals("RUNNING", captor.getValue().getStatus());
        assertEquals("runtime-job-id", captor.getValue().getFlinkJobId());
        assertEquals(11L, captor.getValue().getCurrentExecutionId());
        assertEquals(19L, captor.getValue().getUpdatedBy());
    }

    @Test
    void tenantLookupDoesNotRequireRequestTenantContext() {
        JobMapper jobMapper = mock(JobMapper.class);
        JobVersionMapper versionMapper = mock(JobVersionMapper.class);
        JobExecutionMapper executionMapper = mock(JobExecutionMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        JobExecutionService executionService = mock(JobExecutionService.class);
        when(executionService.getBaseMapper()).thenReturn(executionMapper);
        JobService service = new JobService(
                mock(FlinkClusterService.class),
                tenantAccessService,
                mock(K8sOperatorApplicationSubmitter.class),
                executionService,
                executionMapper,
                mock(JobLineageMapper.class),
                mock(PaimonCatalogMapper.class),
                mock(VariableService.class),
                mock(FlinkSavepointMapper.class),
                mock(FlinkCheckpointHistoryMapper.class),
                mock(JobStatusSyncService.class),
                versionMapper,
                mock(JobVersionService.class),
                mock(SystemDefaultsService.class),
                mock(ImageRegistryConfigService.class),
                mock(NotificationChannelService.class),
                mock(UserService.class),
                mock(JobDependencyValidator.class),
                mock(ServerConnectionService.class),
                mock(StarRocksConnectionService.class),
                mock(SchedulerWorkflowMapper.class),
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerNodeExecutionMapper.class),
                new ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", jobMapper);
        Job job = new Job();
        job.setId(7L);
        job.setTenantId(3L);
        job.setStatus("RUNNING");
        job.setCurrentExecutionId(11L);
        JobExecution execution = new JobExecution();
        execution.setId(11L);
        execution.setVersionName("V3");
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(versionMapper.selectLatestSummaries(3L, List.of(7L))).thenReturn(List.of());
        when(executionMapper.selectLastRunTimes(List.of(7L), 3L)).thenReturn(List.of());
        when(executionService.listRuntimeVersionReferences(List.of(11L), 3L)).thenReturn(List.of(execution));

        Job result = service.getRequiredForTenant(7L, 3L);

        assertSame(job, result);
        assertEquals("V3", result.getCurrentRunningVersionName());
        verify(versionMapper).selectLatestSummaries(3L, List.of(7L));
        verify(tenantAccessService, never()).requireCurrentTenantId();
    }

    private static Job definition(String content) {
        Job job = new Job();
        job.setJobName("orders");
        job.setJobType("SQL");
        job.setRuntimeMode("STREAMING");
        job.setSubmitType("SQL_GATEWAY");
        job.setExecutionMode("standalone");
        job.setClusterId(5L);
        job.setContent(content);
        job.setFlinkConfig("{}");
        job.setParallelism(1);
        job.setAlertRule("FAILED");
        return job;
    }
}
