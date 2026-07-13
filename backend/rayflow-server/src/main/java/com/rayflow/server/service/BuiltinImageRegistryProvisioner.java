package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.config.properties.RayflowDefaultImageRegistryProperties;
import com.rayflow.server.mapper.ImageRegistryConfigMapper;
import com.rayflow.server.model.entity.ImageRegistryConfig;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class BuiltinImageRegistryProvisioner {

    private final ImageRegistryConfigMapper imageRegistryConfigMapper;
    private final RayflowDefaultImageRegistryProperties properties;
    private final SecretCipher secretCipher;

    public ImageRegistryConfig provision(Long tenantId) {
        ImageRegistryConfig existing = imageRegistryConfigMapper.selectOne(
                new LambdaQueryWrapper<ImageRegistryConfig>()
                        .eq(ImageRegistryConfig::getTenantId, tenantId)
                        .last("LIMIT 1"));
        if (existing != null) {
            return existing;
        }

        ImageRegistryConfig config = new ImageRegistryConfig();
        config.setTenantId(tenantId);
        config.setRegistryUrl(properties.registryUrl());
        config.setNamespaceName(properties.namespaceName());
        config.setUsername(properties.username());
        config.setPassword(secretCipher.encrypt(properties.password()));
        config.setEnabled(properties.enabled() ? 1 : 0);
        imageRegistryConfigMapper.insert(config);
        return config;
    }
}
