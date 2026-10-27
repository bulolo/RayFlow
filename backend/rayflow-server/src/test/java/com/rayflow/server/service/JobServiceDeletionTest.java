package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.FlinkCheckpointHistoryMapper;
import com.rayflow.server.mapper.FlinkSavepointMapper;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.mapper.JobLineageMapper;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobServiceDeletionTest {

    private static final Long JOB_ID = 101L;
    private static final Long TENANT_ID = 7L;

    @BeforeAll
    static void initializeMybatisMetadata() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Job.class);
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), JobVersion.class);
    }

    @Test
    void refusesDeletionWhileAnyExecutionIsNonTerminal() {
        Dependencies dependencies = new Dependencies();
        dependencies.prepareJob();
        when(dependencies.executionMapper.countNonTerminalByJob(JOB_ID, TENANT_ID)).thenReturn(1L);

        assertThrows(BusinessException.class, () -> dependencies.service.deleteJob(JOB_ID));

        verify(dependencies.executionMapper, never()).hardDeleteByJob(JOB_ID, TENANT_ID);
        verify(dependencies.versionMapper, never()).hardDeleteByJob(JOB_ID, TENANT_ID);
        verify(dependencies.jobMapper, never()).hardDeleteById(JOB_ID, TENANT_ID);
    }

    @Test
    void deletesExecutionVersionSavepointAndCheckpointRowsWithTheJob() {
        Dependencies dependencies = new Dependencies();
        dependencies.prepareJob();
        when(dependencies.executionMapper.countNonTerminalByJob(JOB_ID, TENANT_ID)).thenReturn(0L);
        when(dependencies.schedulerWorkflowNodeMapper.selectList(any())).thenReturn(List.of());
        when(dependencies.versionMapper.selectAllForJobDeletion(JOB_ID, TENANT_ID)).thenReturn(List.of());
        when(dependencies.jobMapper.hardDeleteById(JOB_ID, TENANT_ID)).thenReturn(1);

        dependencies.service.deleteJob(JOB_ID);

        verify(dependencies.schedulerWorkflowNodeMapper).detachJobReferences(JOB_ID, TENANT_ID);
        verify(dependencies.schedulerNodeExecutionMapper).detachJobReferences(JOB_ID, TENANT_ID);
        verify(dependencies.savepointMapper).hardDeleteByJob(JOB_ID, TENANT_ID);
        verify(dependencies.checkpointMapper).hardDeleteByJob(JOB_ID, TENANT_ID);
        verify(dependencies.executionMapper).hardDeleteByJob(JOB_ID, TENANT_ID);
        verify(dependencies.versionMapper).hardDeleteByJob(JOB_ID, TENANT_ID);
        verify(dependencies.jobMapper).hardDeleteById(JOB_ID, TENANT_ID);
    }

    private static final class Dependencies {
        private final JobMapper jobMapper = mock(JobMapper.class);
        private final JobExecutionMapper executionMapper = mock(JobExecutionMapper.class);
        private final JobVersionMapper versionMapper = mock(JobVersionMapper.class);
        private final SchedulerWorkflowNodeMapper schedulerWorkflowNodeMapper = mock(SchedulerWorkflowNodeMapper.class);
        private final SchedulerNodeExecutionMapper schedulerNodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        private final FlinkSavepointMapper savepointMapper = mock(FlinkSavepointMapper.class);
        private final FlinkCheckpointHistoryMapper checkpointMapper = mock(FlinkCheckpointHistoryMapper.class);
        private final TenantAccessService accessService = mock(TenantAccessService.class);
        private final JobService service = new JobService(
                mock(FlinkClusterService.class),
                accessService,
                mock(K8sOperatorApplicationSubmitter.class),
                mock(JobExecutionService.class),
                executionMapper,
                mock(JobLineageMapper.class),
                mock(PaimonCatalogMapper.class),
                mock(VariableService.class),
                savepointMapper,
                checkpointMapper,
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
                schedulerWorkflowNodeMapper,
                schedulerNodeExecutionMapper,
                new ObjectMapper());

        private void prepareJob() {
            Job job = new Job();
            job.setId(JOB_ID);
            job.setTenantId(TENANT_ID);
            job.setJobType("SHELL");
            job.setStatus("FINISHED");
            when(accessService.requireCurrentTenantId()).thenReturn(TENANT_ID);
            when(jobMapper.selectOne(any())).thenReturn(job);
            ReflectionTestUtils.setField(service, "baseMapper", jobMapper);
        }
    }
}
