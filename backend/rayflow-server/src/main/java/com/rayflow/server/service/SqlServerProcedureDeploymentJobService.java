package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SqlServerProcedureDeploymentJobMapper;
import com.rayflow.server.mapper.SqlServerProcedureDeploymentRecordMapper;
import com.rayflow.server.model.entity.DataSourceConnection;
import com.rayflow.server.model.entity.SqlServerProcedureDeploymentJob;
import com.rayflow.server.model.entity.SqlServerProcedureDeploymentRecord;
import com.rayflow.server.model.enums.DataSourceEngine;
import com.rayflow.server.model.request.resource.SqlServerProcedureDeploymentJobRequest;
import com.rayflow.server.model.response.resource.SqlServerProcedureDeploymentJobResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.sql.Connection;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class SqlServerProcedureDeploymentJobService extends ServiceImpl<SqlServerProcedureDeploymentJobMapper, SqlServerProcedureDeploymentJob> {
    private static final Pattern CREATE_PROCEDURE = Pattern.compile(
            "(?is)^\\s*CREATE\\s+(?:OR\\s+ALTER\\s+)?PROCEDURE\\s+(?:(?:\\[([A-Za-z_][A-Za-z_0-9$#@]*)\\]|([A-Za-z_][A-Za-z_0-9$#@]*))\\s*\\.\\s*)?(?:\\[([A-Za-z_][A-Za-z_0-9$#@]*)\\]|([A-Za-z_][A-Za-z_0-9$#@]*))(?=\\s|\\()" );

    private final TenantAccessService tenantAccessService;
    private final DataSourceConnectionService dataSourceConnectionService;
    private final SqlServerProcedureDeploymentRecordMapper recordMapper;

    public List<SqlServerProcedureDeploymentJobResponse> list(String keyword) {
        String normalized = StringUtils.hasText(keyword) ? keyword.trim() : null;
        List<SqlServerProcedureDeploymentJob> jobs = lambdaQuery()
                .eq(SqlServerProcedureDeploymentJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(normalized != null, q -> q.like(SqlServerProcedureDeploymentJob::getJobName, normalized)
                        .or().like(SqlServerProcedureDeploymentJob::getGroupName, normalized)
                        .or().like(SqlServerProcedureDeploymentJob::getProcedureName, normalized))
                .orderByAsc(SqlServerProcedureDeploymentJob::getGroupName)
                .orderByAsc(SqlServerProcedureDeploymentJob::getJobName).list();
        return jobs.stream().map(this::toResponse).toList();
    }

    public SqlServerProcedureDeploymentJobResponse get(Long id) {
        return toResponse(required(id));
    }

    @Transactional
    public void create(SqlServerProcedureDeploymentJobRequest request) {
        ParsedProcedure parsed = validateDefinition(request.getSqlContent());
        SqlServerProcedureDeploymentJob job = new SqlServerProcedureDeploymentJob();
        apply(job, request, parsed);
        job.setTenantId(tenantAccessService.requireCurrentTenantId());
        save(job);
    }

    @Transactional
    public void update(Long id, SqlServerProcedureDeploymentJobRequest request) {
        SqlServerProcedureDeploymentJob job = required(id);
        ParsedProcedure parsed = validateDefinition(request.getSqlContent());
        boolean definitionChanged = !job.getSqlContent().equals(request.getSqlContent().trim());
        boolean procedureIdentityChanged = !job.getProcedureSchema().equalsIgnoreCase(parsed.schema())
                || !job.getProcedureName().equalsIgnoreCase(parsed.name());
        if (procedureIdentityChanged) {
            Long activeDeployments = recordMapper.selectCount(new LambdaQueryWrapper<SqlServerProcedureDeploymentRecord>()
                    .eq(SqlServerProcedureDeploymentRecord::getJobId, job.getId())
                    .eq(SqlServerProcedureDeploymentRecord::getTenantId, job.getTenantId())
                    .ne(SqlServerProcedureDeploymentRecord::getDeploymentStatus, "UNINSTALLED"));
            if (activeDeployments != null && activeDeployments > 0) {
                throw invalid("存储过程名称或 Schema 有变更，请先卸载所有目标数据库中的旧过程，再保存新定义");
            }
        }
        apply(job, request, parsed);
        updateById(job);
        if (definitionChanged) {
            recordMapper.update(null, new LambdaUpdateWrapper<SqlServerProcedureDeploymentRecord>()
                    .eq(SqlServerProcedureDeploymentRecord::getJobId, job.getId())
                    .eq(SqlServerProcedureDeploymentRecord::getTenantId, job.getTenantId())
                    .eq(SqlServerProcedureDeploymentRecord::getDeploymentStatus, "DEPLOYED")
                    .set(SqlServerProcedureDeploymentRecord::getDeploymentStatus, "OUTDATED"));
        }
    }

    @Transactional
    public void delete(Long id) {
        SqlServerProcedureDeploymentJob job = required(id);
        Long active = recordMapper.selectCount(new LambdaQueryWrapper<SqlServerProcedureDeploymentRecord>()
                .eq(SqlServerProcedureDeploymentRecord::getJobId, job.getId())
                .eq(SqlServerProcedureDeploymentRecord::getTenantId, job.getTenantId())
                .ne(SqlServerProcedureDeploymentRecord::getDeploymentStatus, "UNINSTALLED"));
        if (active != null && active > 0) throw invalid("该部署作业仍有目标数据库未卸载，请先卸载或同步确认过程已删除");
        removeById(job.getId());
    }

    public List<SqlServerProcedureDeploymentJobResponse.Deployment> deploy(Long id, List<Long> dataSourceIds) {
        SqlServerProcedureDeploymentJob job = required(id);
        if (!"ACTIVE".equals(job.getStatus())) throw invalid("部署作业已停用");
        if (dataSourceIds == null || dataSourceIds.isEmpty()) throw invalid("至少选择一个 SQL Server 数据源");
        if (dataSourceIds.size() > 20) throw invalid("一次最多部署到 20 个数据源");
        if (dataSourceIds.stream().anyMatch(i -> i == null) || dataSourceIds.stream().distinct().count() != dataSourceIds.size()) {
            throw invalid("目标数据源列表无效或包含重复项");
        }
        List<SqlServerProcedureDeploymentJobResponse.Deployment> results = new ArrayList<>();
        for (Long dataSourceId : dataSourceIds) {
            DataSourceConnection source = dataSourceConnectionService.requireDatabaseSqlSourceForConfiguration(dataSourceId, job.getTenantId());
            if (source.getEngine() != DataSourceEngine.SQLSERVER) throw invalid("存储过程部署仅支持 SQL Server 数据源");
            if (!DataSourceConnectionService.allowedSqlOperation(source, "COMMAND")) {
                throw invalid("数据源「" + source.getConnectionName() + "」未允许 COMMAND 操作，不能部署过程定义");
            }
            SqlServerProcedureDeploymentRecord record = findRecord(job.getId(), source.getId(), job.getTenantId());
            if (record == null) {
                record = new SqlServerProcedureDeploymentRecord();
                record.setJobId(job.getId());
                record.setDataSourceId(source.getId());
                record.setTenantId(job.getTenantId());
            }
            try {
                try (Connection connection = dataSourceConnectionService.openDatabaseSqlConnection(source, 30_000);
                     Statement statement = connection.createStatement()) {
                    statement.setQueryTimeout(300);
                    statement.execute(job.getSqlContent());
                }
                record.setDeploymentStatus("DEPLOYED");
                record.setLastError(null);
                record.setDeployedAt(LocalDateTime.now());
            } catch (Exception failure) {
                log.warn("SQL Server procedure deployment failed: jobId={}, dataSourceId={}", job.getId(), source.getId(), failure);
                record.setDeploymentStatus("FAILED");
                record.setLastError(truncate(failure.getMessage(), 2000));
            }
            if (record.getId() == null) recordMapper.insert(record); else recordMapper.updateById(record);
            results.add(deployment(record, source.getConnectionName()));
        }
        return results;
    }

    public List<SqlServerProcedureDeploymentJobResponse.Deployment> uninstall(Long id, List<Long> dataSourceIds) {
        SqlServerProcedureDeploymentJob job = required(id);
        validateDataSourceIds(dataSourceIds);
        List<SqlServerProcedureDeploymentJobResponse.Deployment> results = new ArrayList<>();
        for (Long dataSourceId : dataSourceIds) {
            DataSourceConnection source = dataSourceConnectionService.requireDatabaseSqlSourceForConfiguration(dataSourceId, job.getTenantId());
            if (source.getEngine() != DataSourceEngine.SQLSERVER) throw invalid("存储过程卸载仅支持 SQL Server 数据源");
            if (!DataSourceConnectionService.allowedSqlOperation(source, "COMMAND")) {
                throw invalid("数据源「" + source.getConnectionName() + "」未允许 COMMAND 操作，不能卸载过程定义");
            }
            SqlServerProcedureDeploymentRecord record = findRecord(job.getId(), source.getId(), job.getTenantId());
            if (record == null || "UNINSTALLED".equals(record.getDeploymentStatus())) {
                throw invalid("数据源「" + source.getConnectionName() + "」没有待卸载的部署记录");
            }
            try {
                String dropSql = "DROP PROCEDURE IF EXISTS " + quoteIdentifier(job.getProcedureSchema()) + "." + quoteIdentifier(job.getProcedureName());
                try (Connection connection = dataSourceConnectionService.openDatabaseSqlConnection(source, 30_000);
                     Statement statement = connection.createStatement()) {
                    statement.setQueryTimeout(300);
                    statement.execute(dropSql);
                }
                record.setDeploymentStatus("UNINSTALLED");
                record.setLastError(null);
                record.setDeployedAt(null);
            } catch (Exception failure) {
                log.warn("SQL Server procedure uninstall failed: jobId={}, dataSourceId={}", job.getId(), source.getId(), failure);
                record.setDeploymentStatus("FAILED");
                record.setLastError(truncate(failure.getMessage(), 2000));
            }
            recordMapper.updateById(record);
            results.add(deployment(record, source.getConnectionName()));
        }
        return results;
    }

    private static void validateDataSourceIds(List<Long> dataSourceIds) {
        if (dataSourceIds == null || dataSourceIds.isEmpty()) throw invalid("至少选择一个 SQL Server 数据源");
        if (dataSourceIds.size() > 20) throw invalid("一次最多卸载 20 个数据源");
        if (dataSourceIds.stream().anyMatch(i -> i == null) || dataSourceIds.stream().distinct().count() != dataSourceIds.size()) {
            throw invalid("目标数据源列表无效或包含重复项");
        }
    }

    private SqlServerProcedureDeploymentJobResponse toResponse(SqlServerProcedureDeploymentJob job) {
        List<SqlServerProcedureDeploymentJobResponse.Deployment> deployments = recordMapper.selectList(
                        new LambdaQueryWrapper<SqlServerProcedureDeploymentRecord>()
                                .eq(SqlServerProcedureDeploymentRecord::getJobId, job.getId())
                                .eq(SqlServerProcedureDeploymentRecord::getTenantId, job.getTenantId())
                                .orderByDesc(SqlServerProcedureDeploymentRecord::getUpdatedAt))
                .stream().map(record -> {
                    try {
                        DataSourceConnection source = dataSourceConnectionService.requireDatabaseSqlSourceForConfiguration(
                                record.getDataSourceId(), job.getTenantId());
                        return deployment(record, source.getConnectionName());
                    } catch (Exception ignored) {
                        return deployment(record, "已删除的数据源");
                    }
                }).toList();
        return SqlServerProcedureDeploymentJobResponse.builder().id(job.getId()).jobName(job.getJobName())
                .groupName(job.getGroupName()).sqlContent(job.getSqlContent()).procedureSchema(job.getProcedureSchema())
                .procedureName(job.getProcedureName()).status(job.getStatus()).description(job.getDescription())
                .deployments(deployments).createdAt(job.getCreatedAt()).updatedAt(job.getUpdatedAt()).build();
    }

    private SqlServerProcedureDeploymentJob required(Long id) {
        SqlServerProcedureDeploymentJob job = lambdaQuery().eq(SqlServerProcedureDeploymentJob::getId, id)
                .eq(SqlServerProcedureDeploymentJob::getTenantId, tenantAccessService.requireCurrentTenantId()).one();
        if (job == null) throw new BusinessException(ResultCode.NOT_FOUND);
        return job;
    }

    private SqlServerProcedureDeploymentRecord findRecord(Long jobId, Long sourceId, Long tenantId) {
        return recordMapper.selectOne(new LambdaQueryWrapper<SqlServerProcedureDeploymentRecord>()
                .eq(SqlServerProcedureDeploymentRecord::getJobId, jobId)
                .eq(SqlServerProcedureDeploymentRecord::getDataSourceId, sourceId)
                .eq(SqlServerProcedureDeploymentRecord::getTenantId, tenantId));
    }

    private static void apply(SqlServerProcedureDeploymentJob job, SqlServerProcedureDeploymentJobRequest request, ParsedProcedure parsed) {
        job.setJobName(request.getJobName().trim());
        job.setGroupName(StringUtils.hasText(request.getGroupName()) ? request.getGroupName().trim() : null);
        job.setSqlContent(request.getSqlContent().trim());
        job.setProcedureSchema(parsed.schema());
        job.setProcedureName(parsed.name());
        job.setStatus(StringUtils.hasText(request.getStatus()) ? request.getStatus().toUpperCase(Locale.ROOT) : "ACTIVE");
        job.setDescription(request.getDescription());
    }

    private static ParsedProcedure validateDefinition(String sql) {
        if (!StringUtils.hasText(sql) || sql.length() > 64_000) throw invalid("过程定义不能为空且不能超过 64000 字符");
        if (sql.contains("\u0000") || Pattern.compile("(?im)^\\s*GO\\s*(?:--.*)?$").matcher(sql).find()) {
            throw invalid("过程定义不能包含 NUL 或 GO 批次分隔符");
        }
        Matcher matcher = CREATE_PROCEDURE.matcher(sql);
        if (!matcher.find()) throw invalid("请填写单个 CREATE PROCEDURE 或 CREATE OR ALTER PROCEDURE 定义");
        String withoutTrailingComments = sql.replaceAll("(?s)/\\*.*?\\*/\\s*$", "").replaceAll("(?m)--[^\\r\\n]*$", "").trim();
        if (!Pattern.compile("(?is)\\bEND\\s*;?\\s*$").matcher(withoutTrailingComments).find()) {
            throw invalid("请只保存完整的存储过程定义，不要附加 EXEC 或其他 SQL 语句");
        }
        String schema = first(matcher.group(1), matcher.group(2), "dbo");
        String name = first(matcher.group(3), matcher.group(4), null);
        if (name == null || "sys".equalsIgnoreCase(schema)) throw invalid("存储过程名称或 Schema 不合法");
        return new ParsedProcedure(schema, name);
    }

    private static String first(String a, String b, String fallback) { return a != null ? a : b != null ? b : fallback; }
    private static SqlServerProcedureDeploymentJobResponse.Deployment deployment(SqlServerProcedureDeploymentRecord record, String sourceName) {
        return SqlServerProcedureDeploymentJobResponse.Deployment.builder().dataSourceId(record.getDataSourceId())
                .dataSourceName(sourceName).deploymentStatus(record.getDeploymentStatus()).lastError(record.getLastError())
                .deployedAt(record.getDeployedAt()).build();
    }
    private static String quoteIdentifier(String value) { return "[" + value.replace("]", "]]" ) + "]"; }
    private static String truncate(String value, int max) { return value == null ? "部署失败" : value.length() <= max ? value : value.substring(0, max); }
    private static BusinessException invalid(String message) { return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message); }
    private record ParsedProcedure(String schema, String name) { }
}
