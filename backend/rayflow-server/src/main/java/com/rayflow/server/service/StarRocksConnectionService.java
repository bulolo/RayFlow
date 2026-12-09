package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.StarRocksConnectionMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.StarRocksDeploymentRecordMapper;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.entity.StarRocksDeploymentRecord;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Properties;

/**
 * StarRocks connection service.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class StarRocksConnectionService extends ServiceImpl<StarRocksConnectionMapper, StarRocksConnection> {

    private final TenantAccessService tenantAccessService;
    private final SecretCipher secretCipher;
    private final JobMapper jobMapper;
    private final StarRocksDeploymentRecordMapper deploymentRecordMapper;

    public List<StarRocksConnection> listCurrentTenantConnections() {
        return buildTenantConnectionQuery()
                .list();
    }

    public IPage<StarRocksConnection> pageCurrentTenantConnections(Page<StarRocksConnection> page) {
        return buildTenantConnectionQuery()
                .page(page);
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<StarRocksConnection> buildTenantConnectionQuery() {
        return lambdaQuery()
                .eq(StarRocksConnection::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(StarRocksConnection::getId);
    }

    public StarRocksConnection getRequired(Long id) {
        StarRocksConnection connection = lambdaQuery()
                .eq(StarRocksConnection::getId, id)
                .eq(StarRocksConnection::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (connection == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return connection;
    }

    public StarRocksConnection getRequiredForTenant(Long id, Long tenantId) {
        StarRocksConnection connection = lambdaQuery()
                .eq(StarRocksConnection::getId, id)
                .eq(StarRocksConnection::getTenantId, tenantId)
                .last("LIMIT 1")
                .one();
        if (connection == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return connection;
    }

    public void createConnection(StarRocksConnection connection) {
        if (connection.getDatabaseSqlAllowedOperations() == null) connection.setDatabaseSqlAllowedOperations("QUERY");
        validateConnection(connection, null);
        connection.setPassword(secretCipher.encrypt(connection.getPassword()));
        connection.setTenantId(tenantAccessService.requireCurrentTenantId());
        connection.setConnectionStatus("UNTESTED");
        save(connection);
    }

    public void updateConnection(Long id, StarRocksConnection connection) {
        StarRocksConnection existing = getRequired(id);
        connection.setId(existing.getId());
        connection.setTenantId(existing.getTenantId());
        if (connection.getDatabaseSqlAllowedOperations() == null) {
            connection.setDatabaseSqlAllowedOperations(existing.getDatabaseSqlAllowedOperations());
        }
        validatePasswordReuse(existing, connection.getFeAddress(), normalizePort(connection), connection.getPassword());
        if (connection.getPassword() == null || connection.getPassword().isBlank()) {
            connection.setPassword(existing.getPassword());
        } else {
            connection.setPassword(secretCipher.encrypt(connection.getPassword()));
        }
        boolean changed = !Objects.equals(connection.getFeAddress(), existing.getFeAddress())
                || normalizePort(connection) != normalizePort(existing)
                || !normalizeDatabase(connection).equals(normalizeDatabase(existing))
                || !Objects.equals(connection.getUsername(), existing.getUsername())
                || !Objects.equals(connection.getPassword(), existing.getPassword());
        connection.setConnectionStatus(changed ? "UNTESTED" : existing.getConnectionStatus());
        connection.setCheckedAt(changed ? null : existing.getCheckedAt());
        validateConnection(connection, id);
        updateById(connection);
    }

    void validatePasswordReuse(StarRocksConnection existing, String address, int port, String password) {
        boolean sameEndpoint = address != null && existing.getFeAddress() != null
                && existing.getFeAddress().strip().equalsIgnoreCase(address.strip()) && normalizePort(existing) == port;
        DataSourceConnectionService.requirePasswordForEndpointChange(sameEndpoint, existing.getPassword(), password);
    }

    @Transactional
    public void deleteConnection(Long id) {
        StarRocksConnection connection = getRequired(id);
        Long managedDeploymentCount = deploymentRecordMapper.selectCount(new LambdaQueryWrapper<StarRocksDeploymentRecord>()
                .eq(StarRocksDeploymentRecord::getTenantId, connection.getTenantId())
                .eq(StarRocksDeploymentRecord::getConnectionId, id)
                .and(query -> query.isNull(StarRocksDeploymentRecord::getDeploymentStatus)
                        .or()
                        .eq(StarRocksDeploymentRecord::getDeploymentStatus, "DEPLOYED")));
        if (managedDeploymentCount != null && managedDeploymentCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "StarRocks 连接仍有已部署或状态未知的作业，请先卸载或同步确认对象已不存在后再删除");
        }
        jobMapper.clearStarRocksConnectionReferences(connection.getTenantId(), id);
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    public boolean checkConnection(Long id) {
        StarRocksConnection connection = getRequired(id);
        boolean ok = false;
        try (Connection jdbcConnection = openJdbcConnection(connection);
             Statement statement = jdbcConnection.createStatement()) {
            statement.execute("SELECT 1");
            ok = true;
        } catch (Exception e) {
            String database = normalizeDatabase(connection);
            log.warn("Failed to login to StarRocks FE: {}:{}/{}", connection.getFeAddress(), normalizePort(connection), database, e);
            ok = false;
        }
        String nextStatus = ok ? ResourceStatus.ACTIVE.value() : ResourceStatus.UNREACHABLE.value();
        update(new LambdaUpdateWrapper<StarRocksConnection>()
                .eq(StarRocksConnection::getTenantId, connection.getTenantId())
                .eq(StarRocksConnection::getId, connection.getId())
                .eq(StarRocksConnection::getUpdatedAt, connection.getUpdatedAt())
                .set(StarRocksConnection::getConnectionStatus, nextStatus)
                .set(StarRocksConnection::getCheckedAt, LocalDateTime.now()));
        return ok;
    }

    public Connection openJdbcConnection(StarRocksConnection connection) throws java.sql.SQLException {
        return openJdbcConnection(connection, 30_000);
    }

    public Connection openJdbcConnection(StarRocksConnection connection, int socketTimeoutMillis) throws java.sql.SQLException {
        String host = connection.getFeAddress();
        if (host == null || host.isBlank()) {
            throw new java.sql.SQLException("StarRocks FE 地址不能为空");
        }
        int port = normalizePort(connection);
        String database = normalizeDatabase(connection);
        int normalizedSocketTimeout = Math.max(socketTimeoutMillis, 0);
        String jdbcUrl = "jdbc:mysql://" + host.trim() + ":" + port + "/" + database
                + "?connectTimeout=5000&socketTimeout=" + normalizedSocketTimeout
                + "&useSSL=false&allowPublicKeyRetrieval=true";
        Properties properties = new Properties();
        properties.setProperty("user", connection.getUsername() == null ? "" : connection.getUsername().trim());
        properties.setProperty("password", connection.getPassword() == null ? "" : secretCipher.decrypt(connection.getPassword()));
        return DriverManager.getConnection(jdbcUrl, properties);
    }

    public String normalizeDatabase(StarRocksConnection connection) {
        return connection.getDefaultDatabase() == null || connection.getDefaultDatabase().isBlank()
                ? "scm"
                : connection.getDefaultDatabase().trim();
    }

    public int normalizePort(StarRocksConnection connection) {
        return connection.getQueryPort() == null ? 9030 : connection.getQueryPort();
    }

    private void validateConnection(StarRocksConnection connection, Long currentId) {
        Long duplicateCount = lambdaQuery()
                .eq(StarRocksConnection::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(StarRocksConnection::getConnectionName, connection.getConnectionName())
                .ne(currentId != null, StarRocksConnection::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks 连接名称已存在");
        }
    }
}
