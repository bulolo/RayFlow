package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.StarRocksDeploymentJobMapper;
import com.rayflow.server.mapper.StarRocksDeploymentRecordMapper;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.entity.StarRocksDeploymentJob;
import com.rayflow.server.model.entity.StarRocksDeploymentRecord;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.response.resource.StarRocksDeploymentJobResponse;
import com.rayflow.server.model.response.resource.BatchOperationResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class StarRocksDeploymentJobService extends ServiceImpl<StarRocksDeploymentJobMapper, StarRocksDeploymentJob> {

    private static final int BATCH_SIZE = 100;

    private final TenantAccessService tenantAccessService;
    private final StarRocksConnectionService connectionService;
    private final StarRocksDeploymentRecordMapper recordMapper;
    private final UserService userService;

    public List<StarRocksDeploymentJobResponse> listCurrentTenantJobs(String keyword, String group) {
        List<StarRocksDeploymentJob> jobs = buildTenantJobQuery(keyword, group).list();
        Map<Long, List<StarRocksDeploymentJobResponse.StarRocksDeployment>> deploymentsByJobId = loadDeployments(jobs);
        Map<Long, String> userNames = loadUserDisplayNames(jobs);
        return jobs.stream()
                .map(job -> toResponse(job, deploymentsByJobId, userNames))
                .toList();
    }

    public IPage<StarRocksDeploymentJobResponse> pageCurrentTenantJobs(
            Page<StarRocksDeploymentJob> page,
            String keyword,
            String group) {
        IPage<StarRocksDeploymentJob> jobs = buildTenantJobQuery(keyword, group).page(page);
        Map<Long, List<StarRocksDeploymentJobResponse.StarRocksDeployment>> deploymentsByJobId = loadDeployments(jobs.getRecords());
        Map<Long, String> userNames = loadUserDisplayNames(jobs.getRecords());
        return jobs.convert(job -> toResponse(job, deploymentsByJobId, userNames));
    }

    public List<String> listGroups() {
        return baseMapper.selectObjs(new LambdaQueryWrapper<StarRocksDeploymentJob>()
                        .select(StarRocksDeploymentJob::getGroupName)
                        .eq(StarRocksDeploymentJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                        .isNotNull(StarRocksDeploymentJob::getGroupName)
                        .ne(StarRocksDeploymentJob::getGroupName, "")
                        .groupBy(StarRocksDeploymentJob::getGroupName)
                        .orderByAsc(StarRocksDeploymentJob::getGroupName))
                .stream()
                .map(String::valueOf)
                .toList();
    }

    public StarRocksDeploymentJob getRequired(Long id) {
        StarRocksDeploymentJob job = lambdaQuery()
                .eq(StarRocksDeploymentJob::getId, id)
                .eq(StarRocksDeploymentJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    public StarRocksDeploymentJobResponse getResponse(Long id) {
        StarRocksDeploymentJob job = getRequired(id);
        return toResponse(job, loadDeployments(List.of(job)), loadUserDisplayNames(List.of(job)));
    }

    public void createJob(StarRocksDeploymentJob job) {
        validateJob(job, null);
        job.setTenantId(tenantAccessService.requireCurrentTenantId());
        job.setObjectType(normalizeObjectType(job.getObjectType()));
        job.setStatus(normalizeStatus(job.getStatus()));
        job.setSortOrder(job.getSortOrder() == null ? 100 : job.getSortOrder());
        Long currentUserId = tenantAccessService.requireCurrentUser().getId();
        job.setCreatedBy(currentUserId);
        job.setUpdatedBy(currentUserId);
        save(job);
    }

    public void updateJob(Long id, StarRocksDeploymentJob job) {
        StarRocksDeploymentJob existing = getRequired(id);
        validateJob(job, id);
        job.setId(existing.getId());
        job.setTenantId(existing.getTenantId());
        job.setCreatedBy(existing.getCreatedBy());
        job.setUpdatedBy(tenantAccessService.requireCurrentUser().getId());
        job.setObjectType(normalizeObjectType(job.getObjectType()));
        job.setStatus(normalizeStatus(job.getStatus()));
        job.setSortOrder(job.getSortOrder() == null ? 100 : job.getSortOrder());
        updateById(job);
    }

    public void deleteJob(Long id) {
        StarRocksDeploymentJob job = getRequired(id);
        assertNoManagedDeployments(job.getId(), job.getTenantId());
        removeById(job.getId());
    }

    void assertNoManagedDeployments(Long jobId, Long tenantId) {
        Long deploymentCount = recordMapper.selectCount(new LambdaQueryWrapper<StarRocksDeploymentRecord>()
                .eq(StarRocksDeploymentRecord::getTenantId, tenantId)
                .eq(StarRocksDeploymentRecord::getJobId, jobId)
                .and(query -> query.isNull(StarRocksDeploymentRecord::getDeploymentStatus)
                        .or()
                        .ne(StarRocksDeploymentRecord::getDeploymentStatus, "UNINSTALLED")));
        if (deploymentCount != null && deploymentCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "该 StarRocks 部署作业仍有关联的部署记录，请先执行卸载或同步确认对象已不存在后再删除");
        }
    }

    public boolean deployJob(Long id, Long connectionId) {
        StarRocksDeploymentJob job = getRequired(id);
        if (ResourceStatus.INACTIVE.value().equals(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks 部署作业已停用，不能部署");
        }
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        if (hasActiveDeployment(job.getId(), connection.getId())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该部署作业已部署到所选 StarRocks 连接，请先卸载后再重新部署");
        }
        try {
            executeSql(connection, job.getSqlContent());
            upsertDeployment(job, connection, "DEPLOYED", null, true, false);
            return true;
        } catch (Exception e) {
            log.warn("Failed to deploy StarRocks job: jobName={}, connectionId={}", job.getJobName(), connection.getId(), e);
            upsertDeployment(job, connection, "FAILED", e.getMessage(), false, false);
            return false;
        }
    }

    public boolean checkDeployment(Long id, Long connectionId) {
        StarRocksDeploymentJob job = getRequired(id);
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        try {
            boolean exists = objectExists(connection, job);
            upsertDeployment(job, connection, exists ? "DEPLOYED" : "UNINSTALLED", null, false, true);
            return exists;
        } catch (Exception e) {
            log.warn("Failed to check StarRocks deployment: jobName={}, connectionId={}", job.getJobName(), connection.getId(), e);
            upsertDeployment(job, connection, "FAILED", e.getMessage(), false, true);
            return false;
        }
    }

    public StarRocksDeploymentJobResponse syncDeploymentStatus(Long id) {
        StarRocksDeploymentJob job = getRequired(id);
        List<String> failures = syncJobDeploymentRecords(job);
        if (!failures.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "StarRocks 部署状态同步失败：" + String.join("；", failures));
        }
        return getResponse(id);
    }

    public BatchOperationResponse syncAllDeploymentStatus() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        BatchOperationAccumulator result = new BatchOperationAccumulator();
        long lastId = 0;
        while (true) {
            List<StarRocksDeploymentJob> jobs = baseMapper.selectList(new LambdaQueryWrapper<StarRocksDeploymentJob>()
                    .eq(StarRocksDeploymentJob::getTenantId, tenantId)
                    .gt(StarRocksDeploymentJob::getId, lastId)
                    .orderByAsc(StarRocksDeploymentJob::getId)
                    .last("LIMIT " + BATCH_SIZE));
            if (jobs.isEmpty()) {
                break;
            }
            for (StarRocksDeploymentJob job : jobs) {
                try {
                    List<String> failures = syncJobDeploymentRecords(job);
                    if (failures.isEmpty()) {
                        result.recordSuccess();
                    } else {
                        result.recordFailure(job.getId(), job.getJobName(), String.join("；", failures));
                    }
                } catch (Exception e) {
                    log.warn("Failed to sync StarRocks deployment status in batch: jobId={}", job.getId(), e);
                    result.recordFailure(job.getId(), job.getJobName(), e.getMessage());
                }
            }
            lastId = jobs.get(jobs.size() - 1).getId();
        }
        return result.toResponse();
    }

    public boolean dropDeployment(Long id, Long connectionId) {
        StarRocksDeploymentJob job = getRequired(id);
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        try {
            executeSql(connection, dropSql(job));
            upsertDeployment(job, connection, "UNINSTALLED", null, false, true);
            return true;
        } catch (Exception e) {
            log.warn("Failed to drop StarRocks deployment: jobName={}, connectionId={}", job.getJobName(), connection.getId(), e);
            upsertDeployment(job, connection, "FAILED", e.getMessage(), false, true);
            return false;
        }
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<StarRocksDeploymentJob> buildTenantJobQuery(
            String keyword,
            String group) {
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        String normalizedGroup = StringUtils.hasText(group) ? group.trim() : null;
        return lambdaQuery()
                .eq(StarRocksDeploymentJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(StringUtils.hasText(normalizedGroup), StarRocksDeploymentJob::getGroupName, normalizedGroup)
                .and(StringUtils.hasText(normalizedKeyword), query -> query
                        .like(StarRocksDeploymentJob::getJobName, normalizedKeyword)
                        .or()
                        .like(StarRocksDeploymentJob::getGroupName, normalizedKeyword)
                        .or()
                        .like(StarRocksDeploymentJob::getObjectType, normalizedKeyword)
                        .or()
                        .like(StarRocksDeploymentJob::getDatabaseName, normalizedKeyword)
                        .or()
                        .like(StarRocksDeploymentJob::getDescription, normalizedKeyword)
                        .or()
                        .like(StarRocksDeploymentJob::getSqlContent, normalizedKeyword))
                .orderByAsc(StarRocksDeploymentJob::getSortOrder)
                .orderByDesc(StarRocksDeploymentJob::getId);
    }

    private Map<Long, List<StarRocksDeploymentJobResponse.StarRocksDeployment>> loadDeployments(List<StarRocksDeploymentJob> jobs) {
        if (jobs == null || jobs.isEmpty()) {
            return Map.of();
        }
        List<Long> jobIds = jobs.stream().map(StarRocksDeploymentJob::getId).toList();
        List<StarRocksDeploymentRecord> records = recordMapper.selectList(new LambdaQueryWrapper<StarRocksDeploymentRecord>()
                .eq(StarRocksDeploymentRecord::getTenantId, tenantAccessService.requireCurrentTenantId())
                .in(StarRocksDeploymentRecord::getJobId, jobIds)
                .orderByDesc(StarRocksDeploymentRecord::getUpdatedAt));
        Set<Long> connectionIds = records.stream()
                .map(StarRocksDeploymentRecord::getConnectionId)
                .filter(java.util.Objects::nonNull)
                .collect(Collectors.toSet());
        Map<Long, StarRocksConnection> connectionsById = connectionIds.isEmpty()
                ? Map.of()
                : connectionService.listByIds(connectionIds).stream()
                .collect(Collectors.toMap(StarRocksConnection::getId, connection -> connection, (left, right) -> left));
        return records.stream()
                .map(record -> toDeploymentResponse(record, connectionsById.get(record.getConnectionId())))
                .collect(Collectors.groupingBy(StarRocksDeploymentJobResponse.StarRocksDeployment::getJobId));
    }

    private StarRocksDeploymentJobResponse toResponse(
            StarRocksDeploymentJob job,
            Map<Long, List<StarRocksDeploymentJobResponse.StarRocksDeployment>> deploymentsByJobId,
            Map<Long, String> userNames) {
        StarRocksDeploymentJobResponse response = StarRocksDeploymentJobResponse.from(job);
        response.setDeployments(deploymentsByJobId.getOrDefault(job.getId(), List.of()));
        response.setCreatorName(job.getCreatedBy() == null ? null : userNames.get(job.getCreatedBy()));
        response.setUpdaterName(job.getUpdatedBy() == null ? null : userNames.get(job.getUpdatedBy()));
        return response;
    }

    private Map<Long, String> loadUserDisplayNames(List<StarRocksDeploymentJob> jobs) {
        Set<Long> userIds = new HashSet<>();
        for (StarRocksDeploymentJob job : jobs) {
            if (job.getCreatedBy() != null) userIds.add(job.getCreatedBy());
            if (job.getUpdatedBy() != null) userIds.add(job.getUpdatedBy());
        }
        if (userIds.isEmpty()) return Map.of();
        return userService.listByIds(userIds).stream()
                .collect(Collectors.toMap(User::getId, StarRocksDeploymentJobService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private StarRocksDeploymentJobResponse.StarRocksDeployment toDeploymentResponse(StarRocksDeploymentRecord record, StarRocksConnection connection) {
        return StarRocksDeploymentJobResponse.StarRocksDeployment.builder()
                .id(record.getId())
                .jobId(record.getJobId())
                .connectionId(record.getConnectionId())
                .connectionName(connection == null ? null : connection.getConnectionName())
                .feAddress(connection == null ? null : connection.getFeAddress())
                .queryPort(connection == null ? null : connection.getQueryPort())
                .objectName(record.getObjectName())
                .deploymentStatus(record.getDeploymentStatus())
                .lastError(record.getLastError())
                .deployedAt(record.getDeployedAt())
                .checkedAt(record.getCheckedAt())
                .updatedAt(record.getUpdatedAt())
                .build();
    }

    private boolean hasActiveDeployment(Long jobId, Long connectionId) {
        Long count = recordMapper.selectCount(new LambdaQueryWrapper<StarRocksDeploymentRecord>()
                .eq(StarRocksDeploymentRecord::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(StarRocksDeploymentRecord::getJobId, jobId)
                .eq(StarRocksDeploymentRecord::getConnectionId, connectionId)
                .eq(StarRocksDeploymentRecord::getDeploymentStatus, "DEPLOYED"));
        return count != null && count > 0;
    }

    private List<String> syncJobDeploymentRecords(StarRocksDeploymentJob job) {
        List<String> failures = new ArrayList<>();
        List<StarRocksDeploymentRecord> records = recordMapper.selectList(new LambdaQueryWrapper<StarRocksDeploymentRecord>()
                .eq(StarRocksDeploymentRecord::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(StarRocksDeploymentRecord::getJobId, job.getId()));
        for (StarRocksDeploymentRecord record : records) {
            if (record.getConnectionId() == null) {
                String message = "部署记录缺少 StarRocks 连接";
                markDeploymentSyncFailed(record, message);
                failures.add(message);
                continue;
            }
            StarRocksConnection connection;
            try {
                connection = connectionService.getRequired(record.getConnectionId());
            } catch (BusinessException e) {
                // Deployment records outlive their connection rows. Once a connection is
                // deleted there is no way to query its remote state, so discard the stale
                // local record instead of turning every later sync into a permanent failure.
                log.info("Removing orphaned StarRocks deployment record: jobId={}, recordId={}, connectionId={}",
                        job.getId(), record.getId(), record.getConnectionId());
                recordMapper.deleteById(record.getId());
                continue;
            }
            try {
                boolean exists = objectExists(connection, job);
                record.setObjectName(job.getJobName());
                record.setDeploymentStatus(exists ? "DEPLOYED" : "UNINSTALLED");
                record.setLastError(null);
                record.setCheckedAt(LocalDateTime.now());
                recordMapper.updateById(record);
            } catch (Exception e) {
                log.warn("Failed to sync StarRocks deployment: jobName={}, connectionId={}", job.getJobName(), connection.getId(), e);
                markDeploymentSyncFailed(record, e.getMessage());
                failures.add("连接 " + connection.getConnectionName() + " 同步失败："
                        + (StringUtils.hasText(e.getMessage()) ? e.getMessage() : "无法读取 StarRocks 对象"));
            }
        }
        return failures;
    }

    private void markDeploymentSyncFailed(StarRocksDeploymentRecord record, String message) {
        record.setDeploymentStatus("FAILED");
        record.setLastError("同步失败：" + (StringUtils.hasText(message) ? message : "无法读取 StarRocks 对象"));
        record.setCheckedAt(LocalDateTime.now());
        recordMapper.updateById(record);
    }

    private void upsertDeployment(StarRocksDeploymentJob job, StarRocksConnection connection, String status, String lastError, boolean refreshDeployedAt, boolean refreshCheckedAt) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        StarRocksDeploymentRecord record = recordMapper.selectOne(new LambdaQueryWrapper<StarRocksDeploymentRecord>()
                .eq(StarRocksDeploymentRecord::getTenantId, tenantId)
                .eq(StarRocksDeploymentRecord::getJobId, job.getId())
                .eq(StarRocksDeploymentRecord::getConnectionId, connection.getId())
                .last("LIMIT 1"));
        if (record == null) {
            record = new StarRocksDeploymentRecord();
            record.setTenantId(tenantId);
            record.setJobId(job.getId());
            record.setConnectionId(connection.getId());
            record.setObjectName(job.getJobName());
            record.setDeploymentStatus(status);
            record.setLastError(lastError);
            if (refreshDeployedAt) record.setDeployedAt(LocalDateTime.now());
            if (refreshCheckedAt) record.setCheckedAt(LocalDateTime.now());
            recordMapper.insert(record);
            return;
        }
        record.setObjectName(job.getJobName());
        record.setDeploymentStatus(status);
        record.setLastError(lastError);
        if (refreshDeployedAt) record.setDeployedAt(LocalDateTime.now());
        if (refreshCheckedAt) record.setCheckedAt(LocalDateTime.now());
        recordMapper.updateById(record);
    }

    private void executeSql(StarRocksConnection connection, String rawSql) throws Exception {
        List<String> statements = splitSqlStatements(rawSql);
        try (Connection jdbcConnection = connectionService.openJdbcConnection(connection);
             Statement statement = jdbcConnection.createStatement()) {
            for (int i = 0; i < statements.size(); i++) {
                try {
                    statement.execute(statements.get(i));
                } catch (Exception e) {
                    String sqlPreview = statements.get(i).replaceAll("\\s+", " ");
                    if (sqlPreview.length() > 160) sqlPreview = sqlPreview.substring(0, 160) + "…";
                    throw new SQLException("前 " + i + " 条 SQL 已成功；第 " + (i + 1)
                            + "/" + statements.size() + " 条执行失败（" + sqlPreview + "）：" + e.getMessage(), e);
                }
            }
        }
    }

    private boolean objectExists(StarRocksConnection connection, StarRocksDeploymentJob job) throws Exception {
        if ("DDL".equals(normalizeObjectType(job.getObjectType()))) {
            return hasActiveDeployment(job.getId(), connection.getId());
        }
        String table = "MATERIALIZED_VIEW".equals(normalizeObjectType(job.getObjectType()))
                ? "information_schema.materialized_views"
                : "information_schema.tables";
        String sql = "SELECT TABLE_NAME FROM " + table
                + " WHERE TABLE_SCHEMA='" + escapeSqlLiteral(databaseName(job)) + "'"
                + " AND TABLE_NAME='" + escapeSqlLiteral(job.getJobName()) + "'";
        try (Connection jdbcConnection = connectionService.openJdbcConnection(connection);
             Statement statement = jdbcConnection.createStatement();
             ResultSet resultSet = statement.executeQuery(sql)) {
            return resultSet.next();
        }
    }

    private String dropSql(StarRocksDeploymentJob job) {
        String prefix = databaseName(job).isBlank() ? "" : "`" + databaseName(job).replace("`", "``") + "`.";
        String objectName = "`" + job.getJobName().replace("`", "``") + "`";
        return switch (normalizeObjectType(job.getObjectType())) {
            case "MATERIALIZED_VIEW" -> "DROP MATERIALIZED VIEW IF EXISTS " + prefix + objectName;
            case "VIEW" -> "DROP VIEW IF EXISTS " + prefix + objectName;
            case "TABLE" -> "DROP TABLE IF EXISTS " + prefix + objectName;
            default -> throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "DDL 脚本类型不支持自动卸载");
        };
    }

    private List<String> splitSqlStatements(String rawSql) {
        String sql = rawSql == null ? "" : rawSql;
        List<String> statements = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        char quote = 0;
        boolean lineComment = false;
        boolean blockComment = false;
        for (int i = 0; i < sql.length(); i++) {
            char c = sql.charAt(i);
            char next = i + 1 < sql.length() ? sql.charAt(i + 1) : 0;
            if (lineComment) {
                current.append(c);
                if (c == '\n') lineComment = false;
                continue;
            }
            if (blockComment) {
                current.append(c);
                if (c == '*' && next == '/') {
                    current.append(next);
                    i++;
                    blockComment = false;
                }
                continue;
            }
            if (quote != 0) {
                current.append(c);
                if (c == '\\' && next != 0) {
                    current.append(next);
                    i++;
                } else if (c == quote) {
                    if (next == quote) {
                        current.append(next);
                        i++;
                    } else {
                        quote = 0;
                    }
                }
                continue;
            }
            if (c == '-' && next == '-') {
                current.append(c).append(next);
                i++;
                lineComment = true;
            } else if (c == '/' && next == '*') {
                current.append(c).append(next);
                i++;
                blockComment = true;
            } else if (c == '\'' || c == '"' || c == '`') {
                quote = c;
                current.append(c);
            } else if (c == ';') {
                addStatement(statements, current);
            } else {
                current.append(c);
            }
        }
        if (quote != 0 || blockComment) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 脚本包含未闭合的引号或注释");
        }
        addStatement(statements, current);
        if (statements.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 脚本不能为空");
        }
        return statements;
    }

    private void addStatement(List<String> statements, StringBuilder current) {
        String statement = current.toString().trim();
        if (!statement.isBlank()) statements.add(statement);
        current.setLength(0);
    }

    private String databaseName(StarRocksDeploymentJob job) {
        return StringUtils.hasText(job.getDatabaseName()) ? job.getDatabaseName().trim() : "scm";
    }

    private String escapeSqlLiteral(String value) {
        return value == null ? "" : value.replace("'", "''");
    }

    private String normalizeObjectType(String objectType) {
        if (!StringUtils.hasText(objectType)) {
            return "MATERIALIZED_VIEW";
        }
        String normalized = objectType.trim().toUpperCase(Locale.ROOT);
        return switch (normalized) {
            case "MATERIALIZED_VIEW", "TABLE", "VIEW", "DDL" -> normalized;
            default -> throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "对象类型不合法");
        };
    }

    private String normalizeStatus(String status) {
        return ResourceStatus.INACTIVE.value().equals(status) ? ResourceStatus.INACTIVE.value() : ResourceStatus.ACTIVE.value();
    }

    private void validateJob(StarRocksDeploymentJob job, Long currentId) {
        if (!StringUtils.hasText(job.getJobName())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "部署作业名称不能为空");
        }
        if (!StringUtils.hasText(job.getSqlContent())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 脚本不能为空");
        }
        Long duplicateCount = lambdaQuery()
                .eq(StarRocksDeploymentJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(StarRocksDeploymentJob::getJobName, job.getJobName())
                .ne(currentId != null, StarRocksDeploymentJob::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks 部署作业名称已存在");
        }
    }
}
