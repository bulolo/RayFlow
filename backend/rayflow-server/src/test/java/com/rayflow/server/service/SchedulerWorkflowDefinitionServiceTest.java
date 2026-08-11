package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.enums.PublishStatus;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SchedulerWorkflowDefinitionServiceTest {

    @Test
    void runnableCheckAllowsOutdatedJobWhenLatestVersionExists() {
        FlinkJob job = job(PublishStatus.OUTDATED.value(), "standalone");
        FlinkJobMapper jobMapper = jobMapper(job);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L)))
                .thenReturn(List.of(version("V3", null, null)));

        assertDoesNotThrow(() -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void runnableCheckBlocksJobWithoutPublishedVersion() {
        FlinkJob job = job(PublishStatus.UNPUBLISHED.value(), "standalone");
        FlinkJobMapper jobMapper = jobMapper(job);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L))).thenReturn(List.of());

        assertThrows(BusinessException.class, () -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void runnableCheckBlocksK8sApplicationWhenImageIsNotPublished() {
        FlinkJob job = job(PublishStatus.PUBLISHED.value(), "k8s-application");
        FlinkJobMapper jobMapper = jobMapper(job);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L)))
                .thenReturn(List.of(version("V2", PublishStatus.BUILDING.value(), null)));

        assertThrows(BusinessException.class, () -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    private static SchedulerWorkflowDefinitionService service(FlinkJobMapper jobMapper, FlinkJobVersionMapper versionMapper) {
        FlinkJobService flinkJobService = mock(FlinkJobService.class);
        return new SchedulerWorkflowDefinitionService(
                mock(TenantAccessService.class),
                flinkJobService,
                jobMapper,
                versionMapper,
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerWorkflowEdgeMapper.class),
                mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerDefinitionValidator.class));
    }

    private static FlinkJobMapper jobMapper(FlinkJob job) {
        FlinkJobMapper mapper = mock(FlinkJobMapper.class);
        when(mapper.selectList(any())).thenReturn(List.of(job));
        return mapper;
    }

    private static SchedulerWorkflowNode node() {
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("dwm_order");
        node.setFlinkJobId(20L);
        node.setExecutionEnabled(true);
        return node;
    }

    private static FlinkJob job(String publishStatus, String executionMode) {
        FlinkJob job = new FlinkJob();
        job.setId(20L);
        job.setTenantId(2L);
        job.setJobName("dwm-order");
        job.setPublishStatus(publishStatus);
        job.setExecutionMode(executionMode);
        return job;
    }

    private static FlinkJobVersion version(String versionName, String imagePublishStatus, String imageUri) {
        FlinkJobVersion version = new FlinkJobVersion();
        version.setJobId(20L);
        version.setTenantId(2L);
        version.setVersionName(versionName);
        version.setImagePublishStatus(imagePublishStatus);
        version.setImageUri(imageUri);
        return version;
    }
}
