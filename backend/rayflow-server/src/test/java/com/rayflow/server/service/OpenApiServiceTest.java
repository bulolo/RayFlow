package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.OpenApiConfigMapper;
import com.rayflow.server.mapper.OpenApiKeyMapper;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.OpenApiConfig;
import com.rayflow.server.model.entity.OpenApiKey;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.system.OpenApiKeyRequest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class OpenApiServiceTest {
    @Test
    void createsOneTimeKeyWithoutReplacingExistingKeys() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        User user = new User(); user.setId(9L);
        when(access.requireCurrentTenantId()).thenReturn(1L);
        when(access.requireCurrentUser()).thenReturn(user);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(1L); config.setEnabled(true);
        when(configMapper.selectOne(any())).thenReturn(config);
        when(keyMapper.selectList(any())).thenReturn(List.of());
        OpenApiService service = service(configMapper, keyMapper, mock(TenantMapper.class), mock(JobMapper.class), access);
        OpenApiKeyRequest request = new OpenApiKeyRequest(); request.setKeyName("生产对比");

        var response = service.createKey(request);

        ArgumentCaptor<OpenApiKey> captor = ArgumentCaptor.forClass(OpenApiKey.class);
        verify(keyMapper).insert(captor.capture());
        assertThat(response.getApiKey()).startsWith("rfk_");
        assertThat(captor.getValue().getKeyHash()).hasSize(64).doesNotContain(response.getApiKey());
        assertThat(captor.getValue().getEncryptedApiKey()).startsWith("enc:v1:").doesNotContain(response.getApiKey());
        assertThat(testCipher().decrypt(captor.getValue().getEncryptedApiKey())).isEqualTo(response.getApiKey());
        assertThat(captor.getValue().getKeyPrefix()).isEqualTo(response.getApiKey().substring(0, 12));
        assertThat(captor.getValue().getKeyName()).isEqualTo("生产对比");
    }

    @Test
    void rejectsMissingKeyBeforeReadingWorkspace() {
        OpenApiService service = service(mock(OpenApiConfigMapper.class), mock(OpenApiKeyMapper.class), mock(TenantMapper.class),
                mock(JobMapper.class), mock(TenantAccessService.class));
        assertThatThrownBy(() -> service.exportJobs(null, "SQL"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void returnsAllKeysForCurrentWorkspace() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantMapper tenantMapper = mock(TenantMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        OpenApiConfig config = new OpenApiConfig(); config.setEnabled(true); config.setTenantId(1L);
        OpenApiKey first = new OpenApiKey(); first.setId(1L); first.setKeyName("生产对比");
        OpenApiKey second = new OpenApiKey(); second.setId(2L); second.setKeyName("审计平台");
        Tenant tenant = new Tenant(); tenant.setId(1L); tenant.setTenantName("开发"); tenant.setTenantSlug("dev");
        when(access.requireCurrentTenantId()).thenReturn(1L);
        when(configMapper.selectOne(any())).thenReturn(config);
        when(keyMapper.selectList(any())).thenReturn(List.of(second, first));
        when(tenantMapper.selectById(1L)).thenReturn(tenant);

        var response = service(configMapper, keyMapper, tenantMapper, mock(JobMapper.class), access).current();

        assertThat(response.isEnabled()).isTrue();
        assertThat(response.getKeys()).extracting("keyName").containsExactly("审计平台", "生产对比");
    }

    @Test
    void exportsOnlyDefinitionsFromKeyBoundWorkspace() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantMapper tenantMapper = mock(TenantMapper.class);
        JobMapper jobMapper = mock(JobMapper.class);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(true);
        OpenApiKey key = new OpenApiKey(); key.setTenantId(2L); key.setKeyHash("hash");
        Tenant tenant = new Tenant(); tenant.setId(2L); tenant.setTenantSlug("prod"); tenant.setTenantName("生产");
        Job job = new Job(); job.setId(21L); job.setJobName("orders"); job.setJobGroup("dwd"); job.setJobType("JAR");
        job.setContent("orders.jar"); job.setMainClass("com.example.OrdersJob"); job.setArgs("[\"--prod\"]");
        job.setJarUri("local:///opt/flink/usrlib/orders.jar");
        job.setDescription("生产订单汇总作业"); job.setJobTags("production,orders");
        job.setDocUrl("https://docs.example.com/orders"); job.setRuntimeMode("BATCH");
        job.setAlertRule("FAILED,FINISHED");
        when(configMapper.selectOne(any())).thenReturn(config);
        when(keyMapper.selectOne(any())).thenReturn(key);
        when(tenantMapper.selectById(2L)).thenReturn(tenant);
        when(jobMapper.selectList(any())).thenReturn(List.of(job));

        var document = service(configMapper, keyMapper, tenantMapper, jobMapper, mock(TenantAccessService.class))
                .exportJobs("rfk_example", "JAR");

        assertThat(document.getSourceWorkspaceSlug()).isEqualTo("prod");
        assertThat(document.getJobs()).singleElement().satisfies(value -> {
            assertThat(value.getId()).isNull();
            assertThat(value.getJobName()).isEqualTo("orders");
            assertThat(value.getContent()).isEqualTo("orders.jar");
            assertThat(value.getMainClass()).isEqualTo("com.example.OrdersJob");
            assertThat(value.getArgs()).isEqualTo("[\"--prod\"]");
            assertThat(value.getJarUri()).isEqualTo("local:///opt/flink/usrlib/orders.jar");
            assertThat(value.getDescription()).isEqualTo("生产订单汇总作业");
            assertThat(value.getJobTags()).isEqualTo("production,orders");
            assertThat(value.getDocUrl()).isEqualTo("https://docs.example.com/orders");
            assertThat(value.getRuntimeMode()).isEqualTo("BATCH");
            assertThat(value.getAlertRule()).isEqualTo("FAILED,FINISHED");
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"SHELL", "DB_SQL"})
    void exportsTypeSpecificComparisonSettings(String type) {
        var configs = mock(OpenApiConfigMapper.class);
        var keys = mock(OpenApiKeyMapper.class);
        var tenants = mock(TenantMapper.class);
        var jobs = mock(JobMapper.class);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(true);
        OpenApiKey key = new OpenApiKey(); key.setTenantId(2L);
        Tenant tenant = new Tenant(); tenant.setId(2L); tenant.setTenantSlug("prod"); tenant.setTenantName("生产");
        Job job = new Job(); job.setJobName("job"); job.setJobType(type); job.setContent("content");
        job.setShellWorkingDirectory("/opt/jobs"); job.setDatabaseSqlStatementType("QUERY");
        job.setDatabaseSqlResultAssertions("[]"); job.setDatabaseSqlAssertionLogic("AND");
        job.setAlertRecipients("owner");
        when(configs.selectOne(any())).thenReturn(config);
        when(keys.selectOne(any())).thenReturn(key);
        when(tenants.selectById(2L)).thenReturn(tenant);
        when(jobs.selectList(any())).thenReturn(List.of(job));
        var result = service(configs, keys, tenants, jobs, mock(TenantAccessService.class)).exportJobs("rfk_example", type);
        var definition = result.getJobs().get(0);
        assertThat(definition.getJobType()).isEqualTo(type);
        assertThat(definition.getContent()).isEqualTo("content");
        assertThat(definition.getShellWorkingDirectory()).isEqualTo("/opt/jobs");
        assertThat(definition.getDatabaseSqlStatementType()).isEqualTo("QUERY");
        assertThat(definition.getDatabaseSqlResultAssertions()).isEqualTo("[]");
        assertThat(definition.getDatabaseSqlAssertionLogic()).isEqualTo("AND");
        assertThat(definition.getAlertRecipients()).isEqualTo("owner");
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void startsJobWithAnyValidWorkspaceKeyRegardlessOfConsoleLock(boolean locked) {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantMapper tenantMapper = mock(TenantMapper.class);
        JobRuntimeService runtimeService = mock(JobRuntimeService.class);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(true);
        OpenApiKey key = new OpenApiKey(); key.setTenantId(2L);
        Tenant tenant = new Tenant(); tenant.setId(2L); tenant.setTenantSlug("prod");
        Job job = new Job(); job.setId(21L); job.setJobName("orders");
        tenant.setLocked(locked);
        when(keyMapper.selectOne(any())).thenReturn(key);
        when(configMapper.selectOne(any())).thenReturn(config);
        when(tenantMapper.selectById(2L)).thenReturn(tenant);
        when(runtimeService.startJobForTenant(21L, 2L)).thenReturn(job);
        OpenApiService service = new OpenApiService(configMapper, keyMapper, tenantMapper,
                mock(JobMapper.class), mock(TenantAccessService.class), runtimeService,
                mock(SchedulerWorkflowExecutionService.class), testCipher(), keyPermissions());

        var response = service.startJob("rfk_example", 21L);

        assertThat(response.getId()).isEqualTo(21L);
        verify(runtimeService).startJobForTenant(21L, 2L);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void cancelsJobOnlyInKeyBoundWorkspaceRegardlessOfConsoleLock(boolean locked) {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantMapper tenantMapper = mock(TenantMapper.class);
        JobRuntimeService runtimeService = mock(JobRuntimeService.class);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(true);
        OpenApiKey key = new OpenApiKey(); key.setTenantId(2L);
        Tenant tenant = new Tenant(); tenant.setId(2L); tenant.setTenantSlug("prod");
        tenant.setLocked(locked);
        when(keyMapper.selectOne(any())).thenReturn(key);
        when(configMapper.selectOne(any())).thenReturn(config);
        when(tenantMapper.selectById(2L)).thenReturn(tenant);
        OpenApiService service = new OpenApiService(configMapper, keyMapper, tenantMapper,
                mock(JobMapper.class), mock(TenantAccessService.class), runtimeService,
                mock(SchedulerWorkflowExecutionService.class), testCipher(), keyPermissions());

        service.cancelJob("rfk_example", 21L);

        verify(runtimeService).cancelJobForTenant(21L, 2L);
    }

    @Test
    void readsJobStatusOnlyInKeyBoundWorkspace() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantMapper tenantMapper = mock(TenantMapper.class);
        JobRuntimeService runtimeService = mock(JobRuntimeService.class);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(true);
        OpenApiKey key = new OpenApiKey(); key.setTenantId(2L);
        Tenant tenant = new Tenant(); tenant.setId(2L);
        Job job = new Job(); job.setId(21L); job.setTenantId(2L); job.setJobName("orders"); job.setStatus("RUNNING");
        when(keyMapper.selectOne(any())).thenReturn(key);
        when(configMapper.selectOne(any())).thenReturn(config);
        when(tenantMapper.selectById(2L)).thenReturn(tenant);
        when(runtimeService.getJobStatusForTenant(21L, 2L)).thenReturn(job);

        OpenApiService service = new OpenApiService(configMapper, keyMapper, tenantMapper,
                mock(JobMapper.class), mock(TenantAccessService.class), runtimeService,
                mock(SchedulerWorkflowExecutionService.class), testCipher(), keyPermissions());

        var response = service.getJobStatus("rfk_example", 21L);

        assertThat(response.getId()).isEqualTo(21L);
        assertThat(response.getStatus()).isEqualTo("RUNNING");
        verify(runtimeService).getJobStatusForTenant(21L, 2L);
    }

    @Test
    void controlsSchedulerExecutionOnlyInKeyBoundWorkspace() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantMapper tenantMapper = mock(TenantMapper.class);
        SchedulerWorkflowExecutionService schedulerService = mock(SchedulerWorkflowExecutionService.class);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(true);
        OpenApiKey key = new OpenApiKey(); key.setTenantId(2L);
        Tenant tenant = new Tenant(); tenant.setId(2L);
        when(keyMapper.selectOne(any())).thenReturn(key);
        when(configMapper.selectOne(any())).thenReturn(config);
        when(tenantMapper.selectById(2L)).thenReturn(tenant);

        OpenApiService service = new OpenApiService(configMapper, keyMapper, tenantMapper,
                mock(JobMapper.class), mock(TenantAccessService.class), mock(JobRuntimeService.class), schedulerService, testCipher(), keyPermissions());

        service.startSchedulerWorkflow("rfk_example", 10L);
        service.cancelSchedulerExecution("rfk_example", 100L);
        service.getSchedulerExecutionStatus("rfk_example", 100L);

        verify(schedulerService).runWorkflowForTenant(10L, 2L);
        verify(schedulerService).cancelExecutionForTenant(100L, 2L);
        verify(schedulerService).getExecutionStatusForTenant(100L, 2L);
    }

    @Test
    void rejectsInvalidKeyForAutomationWithoutCallingRuntime() {
        JobRuntimeService runtimeService = mock(JobRuntimeService.class);
        OpenApiService service = new OpenApiService(mock(OpenApiConfigMapper.class),
                mock(OpenApiKeyMapper.class), mock(TenantMapper.class),
                mock(JobMapper.class), mock(TenantAccessService.class), runtimeService,
                mock(SchedulerWorkflowExecutionService.class), testCipher(), keyPermissions());

        assertThatThrownBy(() -> service.startJob("invalid", 21L)).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.cancelJob("invalid", 21L)).isInstanceOf(BusinessException.class);
        verifyNoInteractions(runtimeService);
    }

    @Test
    void rejectsAutomationWhenWorkspaceOpenApiIsDisabled() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        JobRuntimeService runtimeService = mock(JobRuntimeService.class);
        OpenApiKey key = new OpenApiKey();
        key.setTenantId(2L);
        OpenApiConfig config = new OpenApiConfig();
        config.setEnabled(false);
        when(keyMapper.selectOne(any())).thenReturn(key);
        when(configMapper.selectOne(any())).thenReturn(config);
        OpenApiService service = new OpenApiService(configMapper, keyMapper, mock(TenantMapper.class),
                mock(JobMapper.class), mock(TenantAccessService.class), runtimeService,
                mock(SchedulerWorkflowExecutionService.class), testCipher(), keyPermissions());

        assertThatThrownBy(() -> service.startJob("test-key", 21L)).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.cancelJob("test-key", 21L)).isInstanceOf(BusinessException.class);
        verifyNoInteractions(runtimeService);
    }

    @Test
    void rejectsExistingKeyWhenWorkspaceOpenApiIsDisabled() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        OpenApiKey key = new OpenApiKey(); key.setTenantId(2L);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(false);
        when(keyMapper.selectOne(any())).thenReturn(key);
        when(configMapper.selectOne(any())).thenReturn(config);

        assertThatThrownBy(() -> service(configMapper, keyMapper, mock(TenantMapper.class),
                mock(JobMapper.class), mock(TenantAccessService.class))
                .exportJobs("rfk_example", null))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void rejectsDuplicateKeyNamesIgnoringCase() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        OpenApiKeyMapper keyMapper = mock(OpenApiKeyMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        OpenApiConfig config = new OpenApiConfig(); config.setEnabled(true);
        OpenApiKey existing = new OpenApiKey(); existing.setKeyName("Production");
        when(access.requireCurrentTenantId()).thenReturn(1L);
        when(configMapper.selectOne(any())).thenReturn(config);
        when(keyMapper.selectList(any())).thenReturn(List.of(existing));
        OpenApiKeyRequest request = new OpenApiKeyRequest(); request.setKeyName("production");

        assertThatThrownBy(() -> service(configMapper, keyMapper, mock(TenantMapper.class),
                mock(JobMapper.class), access).createKey(request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("密钥名称已存在");
    }

    @Test
    void savedKeysRemainReadableToManagersButNotReadOnlyUsers() {
        var configs = mock(OpenApiConfigMapper.class);
        var keys = mock(OpenApiKeyMapper.class);
        var tenants = mock(TenantMapper.class);
        var access = mock(TenantAccessService.class);
        var config = new OpenApiConfig(); config.setEnabled(true); config.setTenantId(1L);
        var tenant = new Tenant(); tenant.setId(1L); tenant.setTenantSlug("dev");
        var user = new User(); user.setId(9L);
        when(access.requireCurrentTenantId()).thenReturn(1L);
        when(access.requireCurrentUser()).thenReturn(user);
        when(configs.selectOne(any())).thenReturn(config);
        when(tenants.selectById(1L)).thenReturn(tenant);
        java.util.List<OpenApiKey> stored = new java.util.ArrayList<>();
        when(keys.selectList(any())).thenAnswer(invocation -> stored);
        org.mockito.Mockito.doAnswer(invocation -> {
            OpenApiKey key = invocation.getArgument(0); key.setId(20L); stored.add(key); return 1;
        }).when(keys).insert(any(OpenApiKey.class));
        var request = new OpenApiKeyRequest(); request.setKeyName("migration");
        var manager = service(configs, keys, tenants, mock(JobMapper.class), access);
        var created = manager.createKey(request);
        assertThat(manager.current().getKeys().get(0).getApiKey()).isEqualTo(created.getApiKey());
        var permissions = mock(WorkspacePermissionService.class);
        var readOnly = new OpenApiService(configs, keys, tenants, mock(JobMapper.class), access,
                mock(JobRuntimeService.class), mock(SchedulerWorkflowExecutionService.class), testCipher(), permissions);
        assertThat(readOnly.current().getKeys().get(0).getApiKey()).isNull();
        OpenApiKey legacy = new OpenApiKey(); legacy.setKeyName("legacy"); legacy.setKeyPrefix("rfk_old"); stored.add(legacy);
        assertThat(manager.current().getKeys().get(1).getApiKey()).isNull();
    }

    private static com.rayflow.server.security.SecretCipher testCipher() {
        return new com.rayflow.server.security.SecretCipher(
                new com.rayflow.server.config.properties.RayflowSecurityProperties("test-encryption-key"),
                new com.rayflow.server.config.properties.RayflowJwtProperties("test-jwt-key", 1000));
    }

    private static WorkspacePermissionService keyPermissions() {
        WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
        when(permissions.hasPermission("open-api:manage")).thenReturn(true);
        return permissions;
    }

    private static OpenApiService service(OpenApiConfigMapper configMapper, OpenApiKeyMapper keyMapper,
                                          TenantMapper tenantMapper,
                                          JobMapper jobMapper, TenantAccessService access) {
        return new OpenApiService(configMapper, keyMapper, tenantMapper, jobMapper, access,
                mock(JobRuntimeService.class), mock(SchedulerWorkflowExecutionService.class), testCipher(), keyPermissions());
    }
}
