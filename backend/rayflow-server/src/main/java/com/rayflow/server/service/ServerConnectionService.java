package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.Session;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.ServerConnectionMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.model.entity.ServerConnection;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.request.resource.ServerConnectionRequest;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Properties;

@Slf4j
@Service
@RequiredArgsConstructor
public class ServerConnectionService extends ServiceImpl<ServerConnectionMapper, ServerConnection> {

    private static final int CONNECT_TIMEOUT_MS = 10_000;

    private final TenantAccessService tenantAccessService;
    private final SecretCipher secretCipher;
    private final FlinkJobMapper flinkJobMapper;
    private final SchedulerWorkflowNodeMapper workflowNodeMapper;

    public List<ServerConnection> listCurrentTenantConnections() {
        return lambdaQuery()
                .eq(ServerConnection::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(ServerConnection::getId)
                .list();
    }

    public ServerConnection getRequired(Long id) {
        return getRequiredForTenant(id, tenantAccessService.requireCurrentTenantId());
    }

    public ServerConnection getRequiredForTenant(Long id, Long tenantId) {
        ServerConnection connection = lambdaQuery()
                .eq(ServerConnection::getId, id)
                .eq(ServerConnection::getTenantId, tenantId)
                .last("LIMIT 1")
                .one();
        if (connection == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "服务器连接不存在或无权访问");
        }
        return connection;
    }

    public void createConnection(ServerConnectionRequest request) {
        ServerConnection connection = new ServerConnection();
        applyRequest(connection, request, null);
        connection.setTenantId(tenantAccessService.requireCurrentTenantId());
        assertUniqueName(connection.getConnectionName(), connection.getTenantId(), null);
        connection.setConnectionStatus("UNTESTED");
        save(connection);
    }

    public void updateConnection(Long id, ServerConnectionRequest request) {
        ServerConnection existing = getRequired(id);
        applyRequest(existing, request, existing);
        assertUniqueName(existing.getConnectionName(), existing.getTenantId(), id);
        existing.setConnectionStatus("UNTESTED");
        updateById(existing);
    }

    public void deleteConnection(Long id) {
        ServerConnection connection = getRequired(id);
        long jobReferences = flinkJobMapper.selectCount(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getServerConnectionId, id)
                .eq(FlinkJob::getTenantId, connection.getTenantId()));
        if (jobReferences > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "服务器连接正在被 Shell 作业使用，不能删除");
        }
        long references = workflowNodeMapper.selectCount(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .eq(SchedulerWorkflowNode::getServerConnectionId, id)
                .eq(SchedulerWorkflowNode::getTenantId, connection.getTenantId()));
        if (references > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "服务器连接正在被调度节点使用，不能删除");
        }
        removeById(id);
    }

    public boolean checkConnection(Long id) {
        ServerConnection connection = getRequired(id);
        boolean success = false;
        try (SshSessionHandle ignored = openSshSession(connection)) {
            success = true;
        } catch (Exception e) {
            log.warn("Failed to connect SSH server: connectionId={}, host={}:{}, error={}",
                    connection.getId(), connection.getHost(), connection.getPort(), e.getMessage());
        }
        connection.setConnectionStatus(success ? ResourceStatus.ACTIVE.value() : ResourceStatus.UNREACHABLE.value());
        updateById(connection);
        return success;
    }

    public SshSessionHandle openSshSession(ServerConnection connection) throws Exception {
        JSch jsch = new JSch();
        if (StringUtils.hasText(connection.getKnownHosts())) {
            jsch.setKnownHosts(new ByteArrayInputStream(connection.getKnownHosts().getBytes(StandardCharsets.UTF_8)));
        }
        if ("PRIVATE_KEY".equals(connection.getAuthType())) {
            String privateKey = secretCipher.decrypt(connection.getEncryptedPrivateKey());
            String passphrase = secretCipher.decrypt(connection.getEncryptedPassphrase());
            if (!StringUtils.hasText(privateKey)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "服务器连接未配置私钥");
            }
            jsch.addIdentity("rayflow-server-key", privateKey.getBytes(StandardCharsets.UTF_8), null,
                    StringUtils.hasText(passphrase) ? passphrase.getBytes(StandardCharsets.UTF_8) : null);
        }
        Session session = jsch.getSession(connection.getUsername(), connection.getHost(), normalizePort(connection.getPort()));
        if ("PASSWORD".equals(connection.getAuthType())) {
            String password = secretCipher.decrypt(connection.getEncryptedPassword());
            if (!StringUtils.hasText(password)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "服务器连接未配置密码");
            }
            session.setPassword(password);
        }
        Properties config = new Properties();
        config.put("StrictHostKeyChecking", StringUtils.hasText(connection.getKnownHosts()) ? "yes" : "no");
        config.put("PreferredAuthentications", "PRIVATE_KEY".equals(connection.getAuthType())
                ? "publickey" : "password,keyboard-interactive");
        session.setConfig(config);
        session.setServerAliveInterval(15_000);
        session.setServerAliveCountMax(2);
        session.connect(CONNECT_TIMEOUT_MS);
        return new SshSessionHandle(session);
    }

    private void applyRequest(ServerConnection target, ServerConnectionRequest request, ServerConnection existing) {
        target.setConnectionName(request.getConnectionName().trim());
        target.setHost(request.getHost().trim());
        target.setPort(normalizePort(request.getPort()));
        target.setUsername(request.getUsername().trim());
        target.setAuthType(request.getAuthType());
        target.setKnownHosts(trimToNull(request.getKnownHosts()));
        target.setDescription(trimToNull(request.getDescription()));
        if ("PASSWORD".equals(request.getAuthType())) {
            String encrypted = encryptReplacement(request.getPassword(), existing == null ? null : existing.getEncryptedPassword());
            if (!StringUtils.hasText(encrypted)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "密码认证必须填写密码");
            }
            target.setEncryptedPassword(encrypted);
            target.setEncryptedPrivateKey(null);
            target.setEncryptedPassphrase(null);
        } else {
            String encryptedKey = encryptReplacement(request.getPrivateKey(), existing == null ? null : existing.getEncryptedPrivateKey());
            if (!StringUtils.hasText(encryptedKey)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "私钥认证必须填写私钥");
            }
            target.setEncryptedPrivateKey(encryptedKey);
            target.setEncryptedPassphrase(encryptReplacement(request.getPassphrase(), existing == null ? null : existing.getEncryptedPassphrase()));
            target.setEncryptedPassword(null);
        }
    }

    private String encryptReplacement(String value, String existing) {
        return StringUtils.hasText(value) ? secretCipher.encrypt(value) : existing;
    }

    private void assertUniqueName(String name, Long tenantId, Long excludedId) {
        long count = lambdaQuery().eq(ServerConnection::getTenantId, tenantId)
                .eq(ServerConnection::getConnectionName, name)
                .ne(excludedId != null, ServerConnection::getId, excludedId).count();
        if (count > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "服务器连接名称已存在");
        }
    }

    private static int normalizePort(Integer port) {
        return port == null ? 22 : port;
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    public static final class SshSessionHandle implements AutoCloseable {
        private final Session session;

        private SshSessionHandle(Session session) {
            this.session = session;
        }

        public Session session() {
            return session;
        }

        @Override
        public void close() {
            if (session != null && session.isConnected()) {
                session.disconnect();
            }
        }
    }
}
