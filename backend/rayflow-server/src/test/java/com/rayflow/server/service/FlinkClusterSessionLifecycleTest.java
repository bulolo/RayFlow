package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.security.SecretCipher;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sSessionRuntimeService;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class FlinkClusterSessionLifecycleTest {
    @BeforeAll
    static void initTables() {
        for (Class<?> type : new Class<?>[]{FlinkCluster.class, Job.class, JobExecution.class}) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), type);
        }
    }

    private final FlinkClusterMapper mapper = mock(FlinkClusterMapper.class);
    private final JobMapper jobs = mock(JobMapper.class);
    private final JobExecutionMapper executions = mock(JobExecutionMapper.class);
    private final K8sSessionRuntimeService runtime = mock(K8sSessionRuntimeService.class);
    private final FlinkClusterService service = spy(new FlinkClusterService(mock(TenantAccessService.class),
            mock(SecretCipher.class), jobs, mock(K8sOperatorApplicationSubmitter.class), null, runtime, executions));

    private FlinkCluster cluster() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(1L);
        cluster.setTenantId(2L);
        cluster.setClusterScope("TENANT");
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        cluster.setStatus("STOPPED");
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        doReturn(cluster).when(service).getRequired(1L);
        when(mapper.selectOne(any())).thenReturn(cluster);
        return cluster;
    }

    @Test
    void submissionRefreshesStatusAndAddressEvenWithoutOpenRuntimePage() {
        FlinkCluster cluster = cluster();
        when(runtime.status(cluster)).thenReturn(new K8sSessionRuntimeService.SessionStatus("RUNNING", "http://new-rest:8081", null));
        FlinkCluster ready = service.lockSessionForSubmission(cluster);
        assertEquals("RUNNING", ready.getStatus());
        assertEquals("http://new-rest:8081", ready.getAddress());
        verify(runtime).status(cluster);
    }

    @Test
    void staleHealthyStateCannotBypassCurrentProbeFailure() {
        FlinkCluster cluster = cluster();
        cluster.setStatus("RUNNING");
        cluster.setAddress("http://old-rest:8081");
        when(runtime.status(cluster)).thenReturn(new K8sSessionRuntimeService.SessionStatus("UNREACHABLE", null, "REST unreachable"));
        assertThrows(BusinessException.class, () -> service.lockSessionForSubmission(cluster));
        assertEquals("UNREACHABLE", cluster.getStatus());
        assertNull(cluster.getAddress());
    }

    @Test
    void activeExecutionBlocksRuntimeStopBeforeAnyKubernetesCall() {
        cluster();
        when(executions.selectCount(any())).thenReturn(1L);
        assertThrows(BusinessException.class, () -> service.stopSession(1L));
        verifyNoInteractions(runtime);
    }

    @Test
    @SuppressWarnings({"unchecked", "rawtypes"})
    void stoppedSessionCanActuallyClearOptionalSettings() {
        FlinkCluster existing = cluster();
        existing.setPodTemplate("old-template");
        existing.setCheckpointDir("s3://old-state");
        FlinkCluster next = new FlinkCluster();
        next.setClusterType("kubernetes");
        next.setDeploymentMode("session");
        next.setImage("flink:2.2.1");
        service.updateCluster(1L, next);
        var wrapper = org.mockito.ArgumentCaptor.forClass(com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper.class);
        verify(mapper).update(org.mockito.ArgumentMatchers.eq(next), wrapper.capture());
        assertTrue(wrapper.getValue().getSqlSet().contains("pod_template="));
        assertTrue(wrapper.getValue().getSqlSet().contains("checkpoint_dir="));
        assertEquals("STOPPED", next.getStatus());
        assertNull(next.getAddress());
    }

    @Test
    void stopTracksDeletionAndDeleteCannotOrphanExistingDeployment() {
        FlinkCluster cluster = cluster();
        when(runtime.status(cluster)).thenReturn(new K8sSessionRuntimeService.SessionStatus("STOPPING", null, "正在停止"));
        assertEquals("STOPPING", service.stopSession(1L).getClusterStatus());
        verify(runtime).stop(cluster);
        when(runtime.exists(cluster)).thenReturn(true);
        assertThrows(BusinessException.class, () -> service.deleteCluster(1L));
        verify(mapper, never()).deleteById(any(java.io.Serializable.class));
    }
}
