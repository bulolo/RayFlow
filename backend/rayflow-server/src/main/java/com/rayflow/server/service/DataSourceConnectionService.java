package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.DataSourceConnectionMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.model.entity.DataSourceConnection;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.enums.DataSourceEngine;
import com.rayflow.server.model.request.resource.DataSourceConnectionRequest;
import com.rayflow.server.model.response.resource.DataSourceConnectionResponse;
import com.rayflow.server.model.response.resource.DataSourceInspection.*;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.sql.Connection;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class DataSourceConnectionService extends ServiceImpl<DataSourceConnectionMapper, DataSourceConnection> {

    private final TenantAccessService tenantAccess;
    private final WorkspacePermissionService permissions;
    private final SecretCipher cipher;
    private final StarRocksConnectionService starRocks;
    private final DataSourceInspector inspector;
    private final JobMapper jobMapper;
    private final JobVersionMapper jobVersionMapper;

    public List<DataSourceConnectionResponse> listVisible() {
        List<String> permissionKeys = permissions.currentPermissions().permissionKeys();
        boolean nativeRead = permissionKeys.contains("data-source:read");
        boolean starRocksRead = permissionKeys.contains("starrocks:read");
        if (!nativeRead && !starRocksRead) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "缺少数据源或 StarRocks 的查看权限");
        }
        List<DataSourceConnectionResponse> rows = new ArrayList<>();
        if (nativeRead) {
            lambdaQuery().eq(DataSourceConnection::getTenantId, tenantAccess.requireCurrentTenantId())
                    .list().stream().map(DataSourceConnectionResponse::from).forEach(rows::add);
        }
        if (starRocksRead) {
            starRocks.listCurrentTenantConnections().stream().map(DataSourceConnectionResponse::from).forEach(rows::add);
        }
        return rows.stream().sorted(Comparator.comparing(DataSourceConnectionResponse::connectionName, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(DataSourceConnectionResponse::engine).thenComparing(DataSourceConnectionResponse::id)).toList();
    }

    public void create(DataSourceConnectionRequest input) {
        persist(input, null);
    }

    @Transactional
    public void update(Long id, DataSourceConnectionRequest input) {
        persist(input, required(id, tenantAccess.requireCurrentTenantId(), true));
    }

    private void persist(DataSourceConnectionRequest input, DataSourceConnection previous) {
        if (input.getEngine() == DataSourceEngine.STARROCKS) throw invalid("请通过现有 StarRocks 连接接口维护此类型");
        var config = configuration(input, previous);
        if (previous != null) validatePasswordReuse(input, previous, config);
        config.setTenantId(tenantAccess.requireCurrentTenantId());
        config.setPassword(StringUtils.hasText(input.getPassword()) ? cipher.encrypt(input.getPassword())
                : previous == null ? null : previous.getPassword());
        config.setConnectionStatus("UNTESTED");
        if (previous != null) {
            config.setId(previous.getId());
            if (!endpointChanged(previous, config)) {
                config.setConnectionStatus(previous.getConnectionStatus());
                config.setCheckedAt(previous.getCheckedAt());
            }
        }
        try {
            if (previous == null) save(config);
            else if (!updateById(config)) throw new BusinessException(ResultCode.NOT_FOUND);
        } catch (DuplicateKeyException duplicate) {
            throw invalid("数据源名称已存在");
        }
    }

    @Transactional
    public void delete(Long id) {
        Long tenantId = tenantAccess.requireCurrentTenantId();
        required(id, tenantId, true);
        if (jobMapper.exists(new LambdaQueryWrapper<Job>()
                .eq(Job::getTenantId, tenantId).eq(Job::getDataSourceConnectionId, id))
                || jobVersionMapper.hasDataSourceReference(tenantId, id)) {
            throw invalid("数据源仍被作业或发布版本引用，无法删除");
        }
        if (!removeById(id)) throw new BusinessException(ResultCode.NOT_FOUND);
    }

    DataSourceConnection requireDatabaseSqlSourceForConfiguration(Long id, Long tenantId) {
        permissions.requirePermission("data-source:read");
        return requireDatabaseSqlCapableSource(required(id, tenantId, true));
    }

    DataSourceConnection requireDatabaseSqlSourceForExecution(Long id, Long tenantId) {
        return requireDatabaseSqlCapableSource(required(id, tenantId, false));
    }

    DataSourceConnection requireDatabaseSqlSourceForExport(Long id, Long tenantId) {
        permissions.requirePermission("data-source:read");
        return required(id, tenantId, false);
    }

    private static DataSourceConnection requireDatabaseSqlCapableSource(DataSourceConnection source) {
        requireActive(source);
        if (source.getEngine() == DataSourceEngine.MONGODB) throw invalid("MongoDB 不支持 DB SQL 作业");
        return source;
    }

    DataSourceConnection findDatabaseSqlSourceByName(String name, DataSourceEngine engine) {
        permissions.requirePermission("data-source:read");
        return lambdaQuery().eq(DataSourceConnection::getTenantId, tenantAccess.requireCurrentTenantId())
                .eq(DataSourceConnection::getConnectionName, name).eq(DataSourceConnection::getEngine, engine)
                .eq(DataSourceConnection::getStatus, "ACTIVE").one();
    }

    Connection openDatabaseSqlConnection(DataSourceConnection source, int socketTimeoutMillis) throws Exception {
        return DataSourceInspector.jdbc(source, password(source), socketTimeoutMillis);
    }

    static boolean allowedSqlOperation(DataSourceConnection source, String operation) {
        return allowedSqlOperation(source.getDatabaseSqlAllowedOperations(), operation);
    }

    static boolean allowedSqlOperation(String configured, String operation) {
        if (!StringUtils.hasText(configured)) return false;
        return java.util.Arrays.stream(configured.split(",")).anyMatch(value -> value.trim().equalsIgnoreCase(operation));
    }

    public Check checkSaved(Long id) {
        var source = active(id);
        Check result = inspector.check(source, password(source));
        update(new LambdaUpdateWrapper<DataSourceConnection>()
                .eq(DataSourceConnection::getId, source.getId())
                .eq(DataSourceConnection::getTenantId, source.getTenantId())
                .eq(DataSourceConnection::getUpdatedAt, source.getUpdatedAt())
                .and(wrapper -> wrapper.isNull(DataSourceConnection::getCheckedAt).or()
                        .le(DataSourceConnection::getCheckedAt, result.checkedAt()))
                .set(DataSourceConnection::getConnectionStatus, result.reachable() ? "REACHABLE" : "UNREACHABLE")
                .set(DataSourceConnection::getCheckedAt, result.checkedAt()));
        return result;
    }

    public Check checkDraft(DataSourceConnectionRequest input, Long id) {
        boolean existingStarRocks = input.getEngine() == DataSourceEngine.STARROCKS;
        String module = existingStarRocks ? "starrocks" : "data-source";
        permissions.requireAllPermissions(List.of(module + ":test", module + (id == null ? ":create" : ":update")));
        if (existingStarRocks) {
            var config = configuration(input, null);
            var saved = id == null ? null : starRocks.getRequired(id);
            if (saved != null) {
                starRocks.validatePasswordReuse(saved, config.getAddress(), config.getPort(), input.getPassword());
            }
            String savedPassword = saved == null || saved.getPassword() == null ? null : cipher.decrypt(saved.getPassword());
            return inspector.check(config, StringUtils.hasText(input.getPassword()) ? input.getPassword() : savedPassword);
        }
        DataSourceConnection previous = id == null ? null : required(id);
        var config = configuration(input, previous);
        if (previous != null) validatePasswordReuse(input, previous, config);
        String password = StringUtils.hasText(input.getPassword()) ? input.getPassword() : password(previous);
        return inspector.check(config, password);
    }

    public List<Namespace> namespaces(Long id) {
        var config = active(id);
        return inspect(() -> inspector.namespaces(config, password(config)));
    }

    public List<ObjectName> objects(Long id, String catalog, String schema) {
        var config = active(id);
        return inspect(() -> inspector.objects(config, password(config), catalog, schema));
    }

    public ObjectDetails details(Long id, String catalog, String schema, String name) {
        var config = active(id);
        return inspect(() -> inspector.details(config, password(config), catalog, schema, name));
    }

    public ObjectPreview preview(Long id, String catalog, String schema, String name) {
        var config = active(id);
        return inspect(() -> inspector.preview(config, password(config), catalog, schema, name));
    }

    public ObjectDefinition definition(Long id, String catalog, String schema, String name) {
        var config = active(id);
        return inspect(() -> inspector.definition(config, password(config), catalog, schema, name));
    }

    private static <T> T inspect(Inspection<T> call) {
        try {
            return call.run();
        } catch (Exception exception) {
            throw invalid(DataSourceInspector.failed(exception).message());
        }
    }

    private String password(DataSourceConnection config) {
        return config == null || config.getPassword() == null ? null : cipher.decrypt(config.getPassword());
    }

    private DataSourceConnection required(Long id) {
        return required(id, tenantAccess.requireCurrentTenantId(), false);
    }

    private DataSourceConnection required(Long id, Long tenantId, boolean lock) {
        var config = lambdaQuery().eq(DataSourceConnection::getId, id)
                .eq(DataSourceConnection::getTenantId, tenantId).last(lock, "FOR UPDATE").one();
        if (config == null) throw new BusinessException(ResultCode.NOT_FOUND);
        return config;
    }

    private DataSourceConnection active(Long id) {
        var config = required(id);
        requireActive(config);
        return config;
    }

    private static void requireActive(DataSourceConnection source) {
        if (!"ACTIVE".equals(source.getStatus())) throw invalid("数据源已停用");
    }

    private static void validatePasswordReuse(DataSourceConnectionRequest input, DataSourceConnection previous,
                                              DataSourceConnection next) {
        boolean sameEndpoint = previous.getAddress().equalsIgnoreCase(next.getAddress())
                && Objects.equals(previous.getPort(), next.getPort());
        if (previous.getEngine() == DataSourceEngine.MONGODB
                && DataSourceInspector.usesMongoUri(previous.getAddress()) && DataSourceInspector.usesMongoUri(next.getAddress())) {
            var oldUri = DataSourceInspector.parseMongoUri(previous.getAddress());
            var newUri = DataSourceInspector.parseMongoUri(next.getAddress());
            sameEndpoint = oldUri.isSrvProtocol() == newUri.isSrvProtocol() && oldUri.getHosts().equals(newUri.getHosts());
        }
        requirePasswordForEndpointChange(sameEndpoint, previous.getPassword(), input.getPassword());
    }

    static void requirePasswordForEndpointChange(boolean sameEndpoint, String storedPassword, String suppliedPassword) {
        if (!sameEndpoint && StringUtils.hasText(storedPassword) && !StringUtils.hasText(suppliedPassword)) {
            throw invalid("连接地址或端口已变更，请重新填写密码");
        }
    }

    private static DataSourceConnection configuration(DataSourceConnectionRequest input, DataSourceConnection previous) {
        DataSourceEngine engine = input.getEngine();
        if (previous != null && previous.getEngine() != engine) throw invalid("已创建的数据源不能更换类型");
        String address = input.getAddress().trim();
        boolean mongo = engine == DataSourceEngine.MONGODB;
        boolean usesUri = mongo && DataSourceInspector.usesMongoUri(address);
        String database = trimmed(input.getDatabaseName());
        if (usesUri) {
            String uriDatabase = DataSourceInspector.parseMongoUri(address).getDatabase();
            if (database == null) database = uriDatabase;
        } else if (!address.matches("[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?")) {
            throw invalid("填写主机名或 IPv4 地址，端口请单独填写");
        }
        String username = trimmed(input.getUsername());
        String namespace = trimmed(input.getNamespaceName());
        if (!mongo && (username == null || database == null && (engine == DataSourceEngine.POSTGRESQL || engine == DataSourceEngine.SQLSERVER))) {
            throw invalid("请填写用户名。PostgreSQL 和 SQL Server 还需填写目标数据库");
        }
        if (mongo && username == null && (StringUtils.hasText(input.getPassword()) || previous != null && previous.getPassword() != null)) {
            throw invalid("使用密码认证时请填写 MongoDB 用户名");
        }
        var config = new DataSourceConnection();
        config.setEngine(engine);
        config.setConnectionName(input.getConnectionName().trim());
        config.setAddress(address);
        config.setPort(usesUri ? null : input.getPort() == null ? engine.defaultPort() : input.getPort());
        config.setDatabaseName(engine == DataSourceEngine.STARROCKS && database == null ? "scm" : database);
        config.setNamespaceName(namespace);
        config.setDatabaseSqlAllowedOperations(normalizeSqlOperations(input.getDatabaseSqlAllowedOperations(), previous, engine));
        config.setUsername(username);
        config.setTls(input.isTls() || address.startsWith("mongodb+srv://"));
        config.setStatus(input.getStatus() == null ? "ACTIVE" : input.getStatus());
        config.setDescription(trimmed(input.getDescription()));
        return config;
    }

    private static String normalizeSqlOperations(List<String> requested, DataSourceConnection previous, DataSourceEngine engine) {
        List<String> values = requested;
        if (values == null && previous != null && StringUtils.hasText(previous.getDatabaseSqlAllowedOperations())) {
            values = List.of(previous.getDatabaseSqlAllowedOperations().split(","));
        }
        if (values == null) values = previous == null ? List.of("QUERY") : List.of();
        Set<String> allowedForEngine = engine == DataSourceEngine.SQLSERVER ? Set.of("QUERY", "COMMAND", "PROCEDURE")
                : engine == DataSourceEngine.MONGODB ? Set.of("QUERY") : Set.of("QUERY", "COMMAND");
        Set<String> normalized = values.stream().filter(StringUtils::hasText).map(value -> value.trim().toUpperCase(java.util.Locale.ROOT))
                .collect(java.util.stream.Collectors.toSet());
        if (!allowedForEngine.containsAll(normalized)) {
            throw invalid("数据源 SQL 操作权限配置无效");
        }
        return List.of("QUERY", "COMMAND", "PROCEDURE").stream().filter(normalized::contains).collect(java.util.stream.Collectors.joining(","));
    }

    private static boolean endpointChanged(DataSourceConnection previous, DataSourceConnection next) {
        return !java.util.Objects.equals(previous.getAddress(), next.getAddress())
                || !java.util.Objects.equals(previous.getPort(), next.getPort())
                || !java.util.Objects.equals(previous.getDatabaseName(), next.getDatabaseName())
                || !java.util.Objects.equals(previous.getNamespaceName(), next.getNamespaceName())
                || !java.util.Objects.equals(previous.getUsername(), next.getUsername())
                || !java.util.Objects.equals(previous.getPassword(), next.getPassword())
                || previous.isTls() != next.isTls();
    }

    private static String trimmed(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }

    @FunctionalInterface
    private interface Inspection<T> {
        T run() throws Exception;
    }
}
