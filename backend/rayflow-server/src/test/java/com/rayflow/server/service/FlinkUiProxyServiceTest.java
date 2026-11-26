package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.WorkspaceRolePermissionMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.User;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

class FlinkUiProxyServiceTest {
    @Test
    void usesTheJobOwnersWorkspaceAndOnlyThePermissionForItsJobType() {
        Job job = new Job();
        job.setId(42L);
        job.setTenantId(2L);
        job.setJobType("SQL");
        User user = new User();
        user.setId(3L);
        var jobs = mock(JobService.class);
        var executions = mock(JobExecutionService.class);
        var access = mock(TenantAccessService.class);
        var memberships = mock(TenantUserService.class);
        var permissionMapper = mock(WorkspaceRolePermissionMapper.class);
        when(jobs.getById(42L)).thenReturn(job);
        when(access.requireCurrentUser()).thenReturn(user);
        when(executions.resolveRuntimeClusterId(null, null)).thenReturn(null);
        var permissions = new WorkspacePermissionService(permissionMapper, access, memberships);
        var service = new FlinkUiProxyService(jobs, executions, mock(FlinkClusterService.class), permissions, null);
        var request = new MockHttpServletRequest("GET", "/api/flink/jobs/42/ui/");
        request.addHeader(TenantAccessService.TENANT_HEADER, "different-workspace");

        assertEquals(403, assertThrows(BusinessException.class, () -> service.proxy(42L, request)).getHttpStatus());
        verifyNoInteractions(executions);

        when(permissionMapper.selectEffectivePermissionKeys(2L, 3L)).thenReturn(List.of("flink-job:read"));
        assertEquals(400, assertThrows(BusinessException.class, () -> service.proxy(42L, request)).getHttpStatus());
        verify(memberships, times(2)).getRequiredMembership(2L, 3L);
        verify(access, never()).requireCurrentTenant();
        verify(executions).resolveRuntimeClusterId(null, null);
    }
}
