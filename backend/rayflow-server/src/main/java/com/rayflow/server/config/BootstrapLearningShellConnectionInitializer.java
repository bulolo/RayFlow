package com.rayflow.server.config;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.config.properties.RayflowLearningShellProperties;
import com.rayflow.server.mapper.ServerConnectionMapper;
import com.rayflow.server.model.entity.ServerConnection;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

@Slf4j
@Component
@Order(39)
@RequiredArgsConstructor
public class BootstrapLearningShellConnectionInitializer implements ApplicationRunner {

    public static final String CONNECTION_NAME = "learning-worker";

    private final RayflowLearningShellProperties properties;
    private final ServerConnectionMapper serverConnectionMapper;
    private final SecretCipher secretCipher;
    private final JdbcTemplate jdbcTemplate;

    @Override
    public void run(ApplicationArguments args) {
        if (!properties.enabled()) {
            return;
        }
        validateProperties();
        Long tenantId = jdbcTemplate.queryForObject(
                "SELECT id FROM rf_tenant WHERE tenant_slug = 'default' AND deleted = 0 LIMIT 1",
                Long.class);
        ServerConnection existing = serverConnectionMapper.selectOne(new LambdaQueryWrapper<ServerConnection>()
                .eq(ServerConnection::getTenantId, tenantId)
                .eq(ServerConnection::getConnectionName, CONNECTION_NAME)
                .last("LIMIT 1"));
        if (existing != null) {
            return;
        }

        ServerConnection connection = new ServerConnection();
        connection.setConnectionName(CONNECTION_NAME);
        connection.setHost(properties.host().trim());
        connection.setPort(properties.port() == null ? 22 : properties.port());
        connection.setUsername(properties.username().trim());
        connection.setAuthType("PASSWORD");
        connection.setEncryptedPassword(secretCipher.encrypt(properties.password()));
        connection.setDescription("本地开发内置：连接 worker 的 Shell 学习服务器（仅 Compose 内网）");
        connection.setConnectionStatus("UNTESTED");
        connection.setTenantId(tenantId);
        serverConnectionMapper.insert(connection);
        log.info("Development learning Shell server connection initialized: {}", CONNECTION_NAME);
    }

    private void validateProperties() {
        if (!StringUtils.hasText(properties.host())
                || !StringUtils.hasText(properties.username())
                || !StringUtils.hasText(properties.password())) {
            throw new IllegalStateException(
                    "rayflow.learning.shell host, username and password are required when enabled");
        }
        if (properties.port() != null && (properties.port() < 1 || properties.port() > 65_535)) {
            throw new IllegalStateException("rayflow.learning.shell.port must be between 1 and 65535");
        }
    }
}
