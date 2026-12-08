package com.rayflow.server.controller;

import com.rayflow.server.exception.GlobalExceptionHandler;
import com.rayflow.server.mapper.WorkspaceRolePermissionMapper;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.security.AuthorizationInterceptor;
import com.rayflow.server.service.DataSourceConnectionService;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.JobService;
import com.rayflow.server.service.StarRocksBrowserService;
import com.rayflow.server.service.StarRocksConnectionService;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantUserService;
import com.rayflow.server.service.WorkspacePermissionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class DataSourceBrowserPermissionsTest {
    private static final String NATIVE_PATH = "/api/data-sources/4";
    private static final String STARROCKS_PATH = "/api/starrocks/connections/4/databases/run/objects/preview";

    private final TenantAccessService access = mock(TenantAccessService.class);
    private final WorkspaceRolePermissionMapper rolePermissions = mock(WorkspaceRolePermissionMapper.class);
    private final DataSourceConnectionService dataSources = mock(DataSourceConnectionService.class);
    private final StarRocksBrowserService starRocks = mock(StarRocksBrowserService.class);
    private final WorkspacePermissionService permissions =
            new WorkspacePermissionService(rolePermissions, access, mock(TenantUserService.class));
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new DataSourceConnectionController(dataSources),
                    new StarRocksConnectionController(mock(StarRocksConnectionService.class), starRocks, permissions))
            .addInterceptors(new AuthorizationInterceptor(access, mock(EditionService.class), permissions, mock(JobService.class)))
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();

    @BeforeEach
    void setWorkspace() {
        User member = new User();
        member.setId(7L);
        Tenant workspace = new Tenant();
        workspace.setId(42L);
        when(access.requireCurrentUser()).thenReturn(member);
        when(access.requireCurrentTenant()).thenReturn(workspace);
    }

    @Test
    void metadataOnlyRoleCanBrowseButCannotPreviewEitherEngine() throws Exception {
        when(rolePermissions.selectEffectivePermissionKeys(42L, 7L))
                .thenReturn(List.of("data-source:read", "starrocks:read"));

        mvc.perform(get(NATIVE_PATH + "/object-details").param("catalog", "warehouse").param("object", "orders"))
                .andExpect(status().isOk());
        mvc.perform(get(STARROCKS_PATH + "/schema")).andExpect(status().isOk());
        mvc.perform(get(NATIVE_PATH + "/object-preview").param("catalog", "warehouse").param("object", "orders"))
                .andExpect(status().isForbidden());
        mvc.perform(get(STARROCKS_PATH + "/preview")).andExpect(status().isForbidden());

        verify(dataSources).details(4L, "warehouse", null, "orders");
        verify(starRocks).getSchema(4L, "default_catalog", "run", "preview", false);
    }

    @Test
    void databaseSqlJobGrantDoesNotGrantResourcePreview() throws Exception {
        when(rolePermissions.selectEffectivePermissionKeys(42L, 7L)).thenReturn(List.of("db-sql-job:read"));

        assertThat(permissions.jobTypesWithPermission("read")).containsExactly("DB_SQL");
        mvc.perform(get(NATIVE_PATH + "/object-preview").param("catalog", "warehouse").param("object", "orders"))
                .andExpect(status().isForbidden());
        mvc.perform(get(STARROCKS_PATH + "/preview")).andExpect(status().isForbidden());
        verifyNoInteractions(dataSources, starRocks);
    }

    @Test
    void nativePreviewGrantDoesNotGrantStarRocksPreview() throws Exception {
        when(rolePermissions.selectEffectivePermissionKeys(42L, 7L))
                .thenReturn(List.of("data-source:read", "data-source:query", "starrocks:read"));

        mvc.perform(get(NATIVE_PATH + "/object-preview").param("catalog", "warehouse").param("object", "orders"))
                .andExpect(status().isOk());
        mvc.perform(get(STARROCKS_PATH + "/preview")).andExpect(status().isForbidden());

        verify(dataSources).preview(4L, "warehouse", null, "orders");
        verifyNoInteractions(starRocks);
    }
}
