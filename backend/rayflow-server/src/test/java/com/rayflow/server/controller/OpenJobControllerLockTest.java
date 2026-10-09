package com.rayflow.server.controller;

import com.rayflow.server.security.AuthorizationInterceptor;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.OpenApiService;
import com.rayflow.server.service.JobService;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantService;
import com.rayflow.server.service.TenantUserService;
import com.rayflow.server.service.UserService;
import com.rayflow.server.service.WorkspacePermissionService;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class OpenJobControllerLockTest {

    @Test
    void automationReachesApiKeyAuthorizationWithoutBrowserSession() throws Exception {
        OpenApiService openApiService = mock(OpenApiService.class);
        UserService users = mock(UserService.class);
        TenantService tenants = mock(TenantService.class);
        TenantUserService memberships = mock(TenantUserService.class);
        TenantAccessService access = new TenantAccessService(users, tenants, memberships);
        var mvc = MockMvcBuilders.standaloneSetup(new OpenJobController(openApiService))
                .addInterceptors(new AuthorizationInterceptor(access, mock(EditionService.class),
                        mock(WorkspacePermissionService.class), mock(JobService.class)))
                .build();

        mvc.perform(post("/api/open/v1/jobs/21:start")
                        .header("X-RayFlow-API-Key", "test-key"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/open/v1/jobs/21:cancel")
                        .header("X-RayFlow-API-Key", "test-key"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/open/v1/jobs/21:status")
                        .header("X-RayFlow-API-Key", "test-key"))
                .andExpect(status().isOk());

        verify(openApiService).startJob("test-key", 21L);
        verify(openApiService).cancelJob("test-key", 21L);
        verify(openApiService).getJobStatus("test-key", 21L);
        verifyNoInteractions(users, tenants, memberships);
    }
}
