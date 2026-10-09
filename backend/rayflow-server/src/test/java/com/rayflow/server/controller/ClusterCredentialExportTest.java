package com.rayflow.server.controller;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.exception.GlobalExceptionHandler;
import com.rayflow.server.security.AuthorizationInterceptor;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.FlinkClusterService;
import com.rayflow.server.service.JobService;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.WorkspacePermissionService;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ClusterCredentialExportTest {
    private final FlinkClusterService clusters = mock(FlinkClusterService.class);
    private final TenantAccessService access = mock(TenantAccessService.class);
    private final WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new ClusterController(clusters))
            .setControllerAdvice(new GlobalExceptionHandler())
            .addInterceptors(new AuthorizationInterceptor(access, mock(EditionService.class), permissions,
                    mock(JobService.class))).build();

    @Test
    void rejectsNonAdminBeforeReadingCredentials() throws Exception {
        doThrow(new BusinessException(ResultCode.FORBIDDEN)).when(permissions).requirePermission("flink-runtime:transfer");
        mvc.perform(post("/api/flink/runtimes/1:export-kube-config")).andExpect(status().isForbidden());
        verifyNoInteractions(clusters);
    }

    @Test
    void adminExportIsNotCacheable() throws Exception {
        when(clusters.exportKubeConfig(1L)).thenReturn("apiVersion: v1");
        mvc.perform(post("/api/flink/runtimes/1:export-kube-config"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.kubeConfigRef").value("apiVersion: v1"));
        verify(permissions).requirePermission("flink-runtime:transfer");
    }
}
