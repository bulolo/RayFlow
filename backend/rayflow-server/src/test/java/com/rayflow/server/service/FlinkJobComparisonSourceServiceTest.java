package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobComparisonSourceMapper;
import com.rayflow.server.model.entity.FlinkJobComparisonSource;
import com.rayflow.server.security.SecretCipher;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobComparisonSourceServiceTest {

    @Test
    void clearsOnlyTheCurrentWorkspaceSource() {
        FlinkJobComparisonSourceMapper mapper = mock(FlinkJobComparisonSourceMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        FlinkJobComparisonSource source = new FlinkJobComparisonSource();
        source.setId(9L);
        source.setTenantId(7L);
        when(access.requireCurrentTenantId()).thenReturn(7L);
        when(mapper.selectOne(any())).thenReturn(source);
        FlinkJobComparisonSourceService service = new FlinkJobComparisonSourceService(
                mapper,
                access,
                mock(SecretCipher.class),
                new ObjectMapper(),
                mock(FlinkJobComparisonService.class),
                mock(BuiltinPluginService.class));

        service.clear();

        verify(access).requireCurrentTenantAdmin();
        verify(mapper).deleteById(9L);
    }
}
