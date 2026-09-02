package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.OpenApiConfigMapper;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.OpenApiConfig;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OpenApiServiceTest {
    @Test
    void generatesOneTimeKeyAndStoresOnlyItsHash() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        User user = new User(); user.setId(9L);
        when(access.requireCurrentTenantId()).thenReturn(1L);
        when(access.requireCurrentUser()).thenReturn(user);
        OpenApiService service = service(configMapper, mock(TenantMapper.class), mock(FlinkJobMapper.class), access);

        var response = service.rotateKey();

        ArgumentCaptor<OpenApiConfig> captor = ArgumentCaptor.forClass(OpenApiConfig.class);
        verify(configMapper).insert(captor.capture());
        assertThat(response.getApiKey()).startsWith("rfk_");
        assertThat(captor.getValue().getKeyHash()).hasSize(64).doesNotContain(response.getApiKey());
        assertThat(captor.getValue().getKeyPrefix()).isEqualTo(response.getApiKey().substring(0, 12));
    }

    @Test
    void rejectsMissingKeyBeforeReadingWorkspace() {
        OpenApiService service = service(mock(OpenApiConfigMapper.class), mock(TenantMapper.class),
                mock(FlinkJobMapper.class), mock(TenantAccessService.class));
        assertThatThrownBy(() -> service.exportJobs("prod", null, "SQL"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void exportsOnlyDefinitionsFromKeyBoundWorkspace() {
        OpenApiConfigMapper configMapper = mock(OpenApiConfigMapper.class);
        TenantMapper tenantMapper = mock(TenantMapper.class);
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        OpenApiConfig config = new OpenApiConfig(); config.setTenantId(2L); config.setEnabled(true);
        Tenant tenant = new Tenant(); tenant.setId(2L); tenant.setTenantSlug("prod"); tenant.setTenantName("生产");
        FlinkJob job = new FlinkJob(); job.setJobName("orders"); job.setJobGroup("dwd"); job.setJobType("JAR");
        job.setContent("orders.jar"); job.setMainClass("com.example.OrdersJob"); job.setArgs("[\"--prod\"]");
        job.setJarUri("local:///opt/flink/usrlib/orders.jar");
        when(configMapper.selectOne(any())).thenReturn(config);
        when(tenantMapper.selectById(2L)).thenReturn(tenant);
        when(jobMapper.selectList(any())).thenReturn(List.of(job));

        var document = service(configMapper, tenantMapper, jobMapper, mock(TenantAccessService.class))
                .exportJobs("prod", "rfk_example", "JAR");

        assertThat(document.getSourceWorkspaceSlug()).isEqualTo("prod");
        assertThat(document.getJobs()).singleElement().satisfies(value -> {
            assertThat(value.getJobName()).isEqualTo("orders");
            assertThat(value.getContent()).isEqualTo("orders.jar");
            assertThat(value.getMainClass()).isEqualTo("com.example.OrdersJob");
            assertThat(value.getArgs()).isEqualTo("[\"--prod\"]");
            assertThat(value.getJarUri()).isEqualTo("local:///opt/flink/usrlib/orders.jar");
        });
    }

    private static OpenApiService service(OpenApiConfigMapper configMapper, TenantMapper tenantMapper,
                                          FlinkJobMapper jobMapper, TenantAccessService access) {
        return new OpenApiService(configMapper, tenantMapper, jobMapper, access);
    }
}
