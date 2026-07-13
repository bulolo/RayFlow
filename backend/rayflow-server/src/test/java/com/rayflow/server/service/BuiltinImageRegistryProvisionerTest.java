package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowDefaultImageRegistryProperties;
import com.rayflow.server.mapper.ImageRegistryConfigMapper;
import com.rayflow.server.model.entity.ImageRegistryConfig;
import com.rayflow.server.security.SecretCipher;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BuiltinImageRegistryProvisionerTest {

    @Test
    void provisionsDefaultTenantRegistryWithRayflowNamespace() {
        ImageRegistryConfigMapper mapper = mock(ImageRegistryConfigMapper.class);
        SecretCipher secretCipher = mock(SecretCipher.class);
        when(mapper.selectOne(any())).thenReturn(null);
        when(secretCipher.encrypt("Share2026")).thenReturn("encrypted-password");
        RayflowDefaultImageRegistryProperties properties = properties();

        new BuiltinImageRegistryProvisioner(mapper, properties, secretCipher).provision(7L);

        ArgumentCaptor<ImageRegistryConfig> captor = ArgumentCaptor.forClass(ImageRegistryConfig.class);
        verify(mapper).insert(captor.capture());
        ImageRegistryConfig config = captor.getValue();
        assertEquals(7L, config.getTenantId());
        assertEquals("http://192.168.103.162:8088", config.getRegistryUrl());
        assertEquals("rayflow", config.getNamespaceName());
        assertEquals("share", config.getUsername());
        assertEquals("encrypted-password", config.getPassword());
        assertEquals(1, config.getEnabled());
    }

    @Test
    void preservesExistingDefaultTenantRegistry() {
        ImageRegistryConfigMapper mapper = mock(ImageRegistryConfigMapper.class);
        SecretCipher secretCipher = mock(SecretCipher.class);
        ImageRegistryConfig existing = new ImageRegistryConfig();
        existing.setId(3L);
        when(mapper.selectOne(any())).thenReturn(existing);

        ImageRegistryConfig actual = new BuiltinImageRegistryProvisioner(mapper, properties(), secretCipher)
                .provision(7L);

        assertSame(existing, actual);
        verify(mapper, never()).insert(any(ImageRegistryConfig.class));
    }

    private static RayflowDefaultImageRegistryProperties properties() {
        return new RayflowDefaultImageRegistryProperties(
                "http://192.168.103.162:8088",
                "rayflow",
                "share",
                "Share2026",
                true);
    }
}
