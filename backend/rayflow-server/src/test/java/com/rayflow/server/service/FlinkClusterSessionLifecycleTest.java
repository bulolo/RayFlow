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
import com.rayflow.server.model.response.flink.FlinkClusterResponse;
import com.rayflow.server.security.SecretCipher;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sSessionRuntimeService;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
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
    private final TenantAccessService tenantAccess = mock(TenantAccessService.class);
    private final SecretCipher cipher = mock(SecretCipher.class);
    private final FlinkClusterService service = spy(new FlinkClusterService(tenantAccess,
            cipher, jobs, mock(K8sOperatorApplicationSubmitter.class), null, runtime, executions));

    private FlinkCluster cluster() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(1L);
        cluster.setTenantId(2L);
        cluster.setClusterScope("TENANT");
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        cluster.setImage("flink:2.2.1");
        cluster.setStatus("STOPPED");
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        doReturn(cluster).when(service).getRequired(1L);
        when(mapper.selectOne(any())).thenReturn(cluster);
        return cluster;
    }

    @Test
    void referenceSearchIsTenantScopedAndPagedWithMinimalFields() {
        cluster();
        when(tenantAccess.requireCurrentTenantId()).thenReturn(7L);
        when(jobs.selectPage(any(), any())).thenAnswer(invocation -> {
            com.baomidou.mybatisplus.extension.plugins.pagination.Page<Job> page = invocation.getArgument(0);
            com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<Job> query = invocation.getArgument(1);
            assertEquals(1, page.getCurrent());
            assertEquals(100, page.getSize());
            String sql = query.getSqlSegment();
            assertTrue(sql.contains("cluster_id"));
            assertTrue(sql.contains("tenant_id"));
            assertTrue(sql.contains("job_name LIKE"));
            assertTrue(sql.contains(" OR "));
            assertTrue(query.getParamNameValuePairs().containsValue(7L));
            assertTrue(query.getParamNameValuePairs().containsValue(Long.MAX_VALUE));
            assertFalse(query.getSqlSelect().contains("sql_content"));
            return page;
        });
        service.listRuntimeReferences(1L, -1, 500, String.valueOf(Long.MAX_VALUE));
        verify(jobs).selectPage(any(), any());
    }

    @Test
    void credentialExportOnlyDecryptsSavedTenantKubernetesConfiguration() {
        var existing = cluster();
        assertEquals("", service.exportKubeConfig(1L));
        verifyNoInteractions(cipher);
        existing.setKubeConfigRef("encrypted-config");
        when(cipher.decrypt("encrypted-config")).thenReturn("apiVersion: v1");
        assertEquals("apiVersion: v1", service.exportKubeConfig(1L));
        existing.setClusterScope("PLATFORM");
        assertThrows(BusinessException.class, () -> service.exportKubeConfig(1L));
        existing.setClusterScope("TENANT");
        existing.setClusterType("standalone");
        assertThrows(BusinessException.class, () -> service.exportKubeConfig(1L));
        verify(cipher, times(1)).decrypt(anyString());
    }

    @Test
    void independentGatewayCheckSupportsAllModesWithoutProbingOrStartingCluster() {
        for (String mode : new String[]{"standalone", "session", "application"}) {
            var cluster = cluster();
            cluster.setClusterType("standalone".equals(mode) ? "standalone" : "kubernetes");
            cluster.setDeploymentMode(mode);
            cluster.setClusterScope("PLATFORM");
            cluster.setStatus("UNREACHABLE");
            cluster.setFlinkVersion("2.2.1");
            doReturn("RUNNING").when(service).probeGatewayStatus(cluster);
            assertEquals("RUNNING", service.checkGateway(1L));
            assertEquals("UNREACHABLE", cluster.getStatus());
            assertEquals("2.2.1", cluster.getFlinkVersion());
        }
        verifyNoInteractions(runtime, jobs, executions);
    }

    @Test
    void independentGatewayCheckReportsMissingAndUnreachableGateway() {
        var cluster = cluster();
        assertEquals("NOT_CONFIGURED", service.checkGateway(1L));
        doReturn("UNREACHABLE").when(service).probeGatewayStatus(cluster);
        assertEquals("UNREACHABLE", service.checkGateway(1L));
        verifyNoInteractions(runtime, jobs, executions);
    }

    @Test
    void disablingAutoStartPreservesSavedGatewayResourcesAndFractionalMemory() {
        var existing = cluster();
        existing.setGatewayCpuRequest(0.125);
        existing.setGatewayHeapMiB(256);
        existing.setMaxTaskManagers(3);
        var edited = new FlinkCluster();
        edited.setClusterType("kubernetes");
        edited.setDeploymentMode("session");
        edited.setImage("flink:2.2.1");
        edited.setDefaultJobManagerMemory("1.5Gi");
        edited.setGatewayAutoStart(false);
        edited.setGatewayCpuRequest(Double.NaN);
        edited.setGatewayHeapMiB(99999);
        service.updateCluster(1L, edited);
        assertEquals(3, edited.getMaxTaskManagers());
        edited.setMaxTaskManagersSpecified(true);
        edited.setMaxTaskManagers(null);
        service.updateCluster(1L, edited);
        assertNull(edited.getMaxTaskManagers());
        assertFalse(edited.getGatewayAutoStart());
        assertEquals(0.125, edited.getGatewayCpuRequest());
        assertEquals(256, edited.getGatewayHeapMiB());
        assertEquals("1.5Gi", edited.getDefaultJobManagerMemory());
        verify(runtime, never()).start(any());
        verify(runtime, never()).stop(any());
        verify(runtime, never()).controlGateway(any(), anyBoolean());
    }

    @Test
    void omittedAdvancedConfigurationIsPreservedAndBlankExplicitlyClearsIt() {
        var existing = cluster();
        existing.setFlinkConfig("{\"restart-strategy.type\":\"fixed-delay\"}");
        var edited = new FlinkCluster();
        edited.setClusterType("kubernetes");
        edited.setDeploymentMode("session");
        edited.setImage("flink:2.2.1");
        service.updateCluster(1L, edited);
        assertEquals(existing.getFlinkConfig(), edited.getFlinkConfig());
        edited.setFlinkConfig("");
        service.updateCluster(1L, edited);
        assertEquals("{}", edited.getFlinkConfig());
        verify(runtime, never()).start(any());
        verify(runtime, never()).stop(any());
    }

    @Test
    void runningSessionResourceChangesSaveForNextRestartWithoutChangingLiveState() {
        var existing = cluster();
        existing.setStatus("RUNNING");
        existing.setAddress("http://flink-session:8081");
        existing.setGatewayAddress("http://flink-gateway:8083");
        existing.setGatewayStatus("RUNNING");
        existing.setNamespaceName("old-namespace");
        existing.setKubeConfigRef("encrypted-old-kubeconfig");
        when(executions.selectCount(any())).thenReturn(1L);

        var edited = new FlinkCluster();
        edited.setClusterType("kubernetes");
        edited.setDeploymentMode("session");
        edited.setImage("flink:2.2.1");
        edited.setDefaultTaskManagerCpu(8.0);
        edited.setDefaultTaskManagerMemory("10Gi");
        edited.setGatewayAutoStart(false);
        edited.setNamespaceName("new-namespace");
        edited.setKubeConfigRef(FlinkClusterResponse.SECRET_MASK);
        service.updateCluster(1L, edited);

        assertEquals("RUNNING", edited.getStatus());
        assertEquals("http://flink-session:8081", edited.getAddress());
        assertEquals("http://flink-gateway:8083", edited.getGatewayAddress());
        assertEquals("RUNNING", edited.getGatewayStatus());
        assertEquals(8.0, edited.getDefaultTaskManagerCpu());
        assertEquals("10Gi", edited.getDefaultTaskManagerMemory());
        assertTrue(edited.getPendingRestart());
        assertEquals("old-namespace", edited.getPendingRestartNamespaceName());
        assertEquals("encrypted-old-kubeconfig", edited.getPendingRestartKubeConfigRef());
        verify(executions, never()).selectCount(any());
        verify(runtime, never()).stop(any());
        verify(runtime, never()).start(any());
    }

    @Test
    void metadataOnlyEditDoesNotSetPendingRestart() {
        var existing = cluster();
        existing.setStatus("RUNNING");
        existing.setAddress("http://flink-session:8081");
        var edited = new FlinkCluster();
        edited.setClusterType("kubernetes");
        edited.setDeploymentMode("session");
        edited.setImage("flink:2.2.1");
        edited.setClusterName("renamed");
        edited.setDescription("updated description");

        service.updateCluster(1L, edited);

        assertFalse(edited.getPendingRestart());
        assertEquals("RUNNING", edited.getStatus());
        assertEquals("http://flink-session:8081", edited.getAddress());
    }

    @Test
    void startingWithPendingConfigurationClearsMarkOnlyAfterResourcesAreCreated() {
        var existing = cluster();
        existing.setPendingRestart(true);
        when(runtime.start(existing)).thenReturn(true);
        when(runtime.status(existing)).thenReturn(new K8sSessionRuntimeService.SessionStatus(
                "STARTING", null, "NOT_CONFIGURED", null, "starting"));

        service.startSession(1L);

        assertFalse(existing.getPendingRestart());
    }

    @Test
    void pendingRestartStopAndStatusUsePreviousNamespaceAndCredentials() {
        var existing = cluster();
        existing.setStatus("RUNNING");
        existing.setPendingRestart(true);
        existing.setNamespaceName("desired-namespace");
        existing.setKubeConfigRef("encrypted-desired-kubeconfig");
        existing.setPendingRestartNamespaceName("active-namespace");
        existing.setPendingRestartKubeConfigRef("encrypted-active-kubeconfig");
        when(runtime.status(any())).thenReturn(new K8sSessionRuntimeService.SessionStatus(
                "STOPPED", null, "NOT_CONFIGURED", null, "stopped"));

        service.stopSession(1L);

        verify(runtime).stop(argThat(context -> "active-namespace".equals(context.getNamespaceName())
                && "encrypted-active-kubeconfig".equals(context.getKubeConfigRef())));
        verify(runtime).status(argThat(context -> "active-namespace".equals(context.getNamespaceName())
                && "encrypted-active-kubeconfig".equals(context.getKubeConfigRef())));
        assertTrue(existing.getPendingRestart());
    }

    @Test
    void savingGatewayResourcesNeverTouchesRunningSessionOrGateway() {
        cluster();
        var fields = TableInfoHelper.getTableInfo(FlinkCluster.class).getFieldList();
        assertEquals("gateway_memory_request_mi_b", fields.stream().filter(f -> "gatewayMemoryRequestMiB".equals(f.getProperty())).findFirst().orElseThrow().getColumn());
        var settings = new FlinkCluster();
        settings.setGatewayHeapMiB(256);
        service.updateGatewayResources(1L, settings);
        verifyNoInteractions(runtime);
        assertThrows(BusinessException.class, () -> {
            settings.setGatewayHeapMiB(2048);
            service.updateGatewayResources(1L, settings);
        });
    }

    @Test
    void stoppedGatewayDoesNotBlockSessionForRestSubmission() {
        var cluster = cluster();
        when(runtime.status(cluster)).thenReturn(new K8sSessionRuntimeService.SessionStatus("RUNNING", "http://rest", "STOPPED", null, null));
        var locked = service.lockSessionForSubmission(cluster);
        assertEquals("RUNNING", locked.getStatus());
        assertEquals("STOPPED", locked.getGatewayStatus());
        verify(runtime, never()).controlGateway(any(), anyBoolean());
    }

    @Test
    void gatewayStopDoesNotStopSessionOrCancelRunningJobs() {
        var cluster = cluster();
        when(runtime.status(cluster)).thenReturn(new K8sSessionRuntimeService.SessionStatus("RUNNING", "http://rest", "STOPPED", null, null));
        assertEquals("STOPPED", service.controlSessionGateway(1L, false).getGatewayStatus());
        verify(runtime).controlGateway(cluster, false);
        verify(runtime, never()).stop(any());
        verify(runtime, never()).start(any());
    }

    @Test
    void submittingExecutionBlocksGatewayStop() {
        cluster();
        when(executions.selectCount(any())).thenReturn(1L);
        assertThrows(BusinessException.class, () -> service.controlSessionGateway(1L, false));
        verifyNoInteractions(runtime);
    }

    @Test
    void submissionRefreshesStatusAndAddressEvenWithoutOpenRuntimePage() {
        FlinkCluster cluster = cluster();
        when(runtime.status(cluster)).thenReturn(new K8sSessionRuntimeService.SessionStatus("RUNNING", "http://new-rest:8081", "RUNNING", "http://new-gateway:8083", null));
        FlinkCluster ready = service.lockSessionForSubmission(cluster);
        assertEquals("RUNNING", ready.getStatus());
        assertEquals("http://new-rest:8081", ready.getAddress());
        assertEquals("http://new-gateway:8083", ready.getGatewayAddress());
        assertEquals("RUNNING", ready.getGatewayStatus());
        verify(runtime).status(cluster);
    }

    @Test
    void staleHealthyStateCannotBypassCurrentProbeFailure() {
        FlinkCluster cluster = cluster();
        cluster.setStatus("RUNNING");
        cluster.setAddress("http://old-rest:8081");
        cluster.setGatewayAddress("http://old-gateway:8083");
        when(runtime.status(cluster)).thenReturn(new K8sSessionRuntimeService.SessionStatus("UNREACHABLE", null, "REST unreachable"));
        assertThrows(BusinessException.class, () -> service.lockSessionForSubmission(cluster));
        assertEquals("UNREACHABLE", cluster.getStatus());
        assertNull(cluster.getAddress());
        assertNull(cluster.getGatewayAddress());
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
