package com.rayflow.server.service;

import com.rayflow.server.mapper.ProjectMapper;
import com.rayflow.server.model.entity.Project;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProjectAccessServiceTest {
    @AfterEach
    void clearRequestContext() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void legacyRequestWithoutProjectHeaderUsesTenantDefault() {
        ProjectMapper mapper = mock(ProjectMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        Project project = project(11L, 3L);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(3L);
        when(mapper.selectOne(any())).thenReturn(project);
        bindRequest(new MockHttpServletRequest());

        assertEquals(11L, new ProjectAccessService(mapper, tenantAccessService).requireCurrentProjectId());
        verify(mapper).selectOne(any());
    }

    @Test
    void explicitProjectHeaderIsResolvedInsideCurrentTenant() {
        ProjectMapper mapper = mock(ProjectMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        Project project = project(19L, 3L);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(3L);
        when(mapper.selectOne(any())).thenReturn(project);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader(ProjectAccessService.PROJECT_HEADER, "19");
        bindRequest(request);

        assertEquals(19L, new ProjectAccessService(mapper, tenantAccessService).requireCurrentProjectId());
    }

    private static Project project(Long id, Long tenantId) {
        Project project = new Project();
        project.setId(id);
        project.setTenantId(tenantId);
        project.setIsDefault(true);
        return project;
    }

    private static void bindRequest(HttpServletRequest request) {
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }
}
