package com.rayflow.server.service;

import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.request.system.SystemDefaultsRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class SystemDefaultsServiceTest {
    @Test
    void savesPreviewDefaultsAndPreservesThemForOlderClients() {
        TenantAccessService access = mock(TenantAccessService.class);
        TenantService tenants = mock(TenantService.class);
        Tenant tenant = new Tenant();
        when(access.requireCurrentTenant()).thenReturn(tenant);
        SystemDefaultsService service = new SystemDefaultsService(access, tenants);
        assertThat(service.getCurrentTenantDefaults().getPreviewParallelism()).isEqualTo(1);
        assertThat(service.getCurrentTenantDefaults().getPreviewTimeoutSeconds()).isEqualTo(60);

        SystemDefaultsRequest request = new SystemDefaultsRequest();
        request.setPreviewParallelism(10);
        request.setPreviewTimeoutSeconds(300);
        service.updateCurrentTenantDefaults(request);
        assertThat(tenant.getPreviewParallelism()).isEqualTo(10);
        assertThat(tenant.getPreviewTimeoutSeconds()).isEqualTo(300);
        service.updateCurrentTenantDefaults(new SystemDefaultsRequest());
        assertThat(service.getCurrentTenantDefaults().getPreviewParallelism()).isEqualTo(10);
        assertThat(service.getCurrentTenantDefaults().getPreviewTimeoutSeconds()).isEqualTo(300);
        verify(tenants, times(2)).updateById(tenant);
    }
}
