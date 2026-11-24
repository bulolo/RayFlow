package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.PluginInstallationMapper;
import com.rayflow.server.model.entity.PluginInstallation;
import com.rayflow.server.model.entity.User;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class BuiltinPluginServiceTest {

    @Test
    void listsCatalogWithWorkspaceInstallationState() {
        PluginInstallationMapper mapper = mock(PluginInstallationMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        PluginInstallation installation = new PluginInstallation();
        installation.setPluginKey(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        when(access.requireCurrentTenantId()).thenReturn(7L);
        when(mapper.selectList(any())).thenReturn(List.of(installation));

        BuiltinPluginService service = new BuiltinPluginService(mapper, access, mock(EditionService.class));
        var plugins = service.listWorkspaceCatalog();

        assertThat(plugins).extracting("pluginKey")
                .containsExactly(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON,
                        BuiltinPluginService.STREAMPARK_MIGRATION, BuiltinPluginService.RAYFLOW_MIGRATION,
                        BuiltinPluginService.FLINK_SQL_LINEAGE, BuiltinPluginService.FLINK_MONITORING);
        assertThat(plugins.get(0).isInstalled()).isTrue();
        assertThat(plugins.get(1).isInstalled()).isFalse();
    }

    @Test
    void listsPlatformCatalogWithoutResolvingWorkspace() {
        PluginInstallationMapper mapper = mock(PluginInstallationMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);

        var plugins = new BuiltinPluginService(mapper, access, mock(EditionService.class)).listPlatformCatalog();

        assertThat(plugins).allSatisfy(plugin -> {
            assertThat(plugin.getPluginKey()).isNotBlank();
            assertThat(plugin.getName()).isNotBlank();
        });
        verifyNoInteractions(mapper, access);
    }

    @Test
    void installsPluginForCurrentWorkspace() {
        PluginInstallationMapper mapper = mock(PluginInstallationMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        User user = new User();
        user.setId(11L);
        when(access.requireCurrentTenantId()).thenReturn(7L);
        when(access.requireCurrentUser()).thenReturn(user);
        BuiltinPluginService service = new BuiltinPluginService(mapper, access, mock(EditionService.class));

        var response = service.install(BuiltinPluginService.STREAMPARK_MIGRATION);

        ArgumentCaptor<PluginInstallation> captor = ArgumentCaptor.forClass(PluginInstallation.class);
        verify(mapper).insert(captor.capture());
        assertThat(response.isInstalled()).isTrue();
        assertThat(response.getInstalledVersion()).isEqualTo("1.0.0");
        assertThat(captor.getValue()).satisfies(value -> {
            assertThat(value.getTenantId()).isEqualTo(7L);
            assertThat(value.getPluginKey()).isEqualTo(BuiltinPluginService.STREAMPARK_MIGRATION);
            assertThat(value.getInstalledVersion()).isEqualTo("1.0.0");
        });
    }

    @Test
    void rejectsUnknownPlugin() {
        BuiltinPluginService service = new BuiltinPluginService(
                mock(PluginInstallationMapper.class), mock(TenantAccessService.class), mock(EditionService.class));

        assertThatThrownBy(() -> service.install("unknown"))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("插件不存在");
    }

    @Test
    void removesPluginOnlyFromCurrentWorkspace() {
        PluginInstallationMapper mapper = mock(PluginInstallationMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        PluginInstallation installation = new PluginInstallation();
        installation.setId(23L);
        when(access.requireCurrentTenantId()).thenReturn(7L);
        when(mapper.selectOne(any())).thenReturn(installation);

        new BuiltinPluginService(mapper, access, mock(EditionService.class)).uninstall(BuiltinPluginService.STREAMPARK_MIGRATION);

        verify(mapper).deleteById(23L);
    }
}
