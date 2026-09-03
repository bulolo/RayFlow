package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.StreamParkMigrationSourceMapper;
import com.rayflow.server.model.entity.StreamParkMigrationSource;
import com.rayflow.server.model.request.flink.StreamParkMigrationSourceRequest;
import com.rayflow.server.model.response.flink.StreamParkMigrationSourceResponse;
import com.rayflow.server.model.response.flink.StreamParkSourceJobResponse;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;

@Service
@RequiredArgsConstructor
public class StreamParkMigrationSourceService {
    private final StreamParkMigrationSourceMapper mapper;
    private final StreamParkSourceRepository sourceRepository;
    private final TenantAccessService tenantAccessService;
    private final BuiltinPluginService pluginService;
    private final SecretCipher secretCipher;

    public StreamParkMigrationSourceResponse get() {
        pluginService.requireInstalled(BuiltinPluginService.STREAMPARK_MIGRATION);
        return StreamParkMigrationSourceResponse.from(entity());
    }

    @Transactional
    public StreamParkMigrationSourceResponse save(StreamParkMigrationSourceRequest request) {
        pluginService.requireInstalled(BuiltinPluginService.STREAMPARK_MIGRATION);
        tenantAccessService.requireCurrentTenantAdmin();
        String normalizedHost = normalizeHost(request.getHost());
        String normalizedDatabase = normalizeDatabase(request.getDatabaseName());
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        StreamParkMigrationSource source = entity();
        if (source == null) {
            source = new StreamParkMigrationSource();
            source.setTenantId(tenantId);
            source.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        }
        source.setHost(normalizedHost);
        source.setPort(request.getPort());
        source.setDatabaseName(normalizedDatabase);
        source.setUsername(request.getUsername().trim());
        if (StringUtils.hasText(request.getPassword())) {
            source.setEncryptedPassword(secretCipher.encrypt(request.getPassword()));
        }
        if (!StringUtils.hasText(source.getEncryptedPassword())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "首次配置必须填写数据库密码");
        }
        if (source.getId() == null) mapper.insert(source); else mapper.updateById(source);
        return StreamParkMigrationSourceResponse.from(source);
    }

    @Transactional
    public void clear() {
        pluginService.requireInstalled(BuiltinPluginService.STREAMPARK_MIGRATION);
        tenantAccessService.requireCurrentTenantAdmin();
        StreamParkMigrationSource source = entity();
        if (source != null) mapper.deleteById(source.getId());
    }

    public int test() {
        pluginService.requireInstalled(BuiltinPluginService.STREAMPARK_MIGRATION);
        return sourceRepository.testConnection(requiredConnectionDetails());
    }

    public List<StreamParkSourceJobResponse> listJobs() {
        pluginService.requireInstalled(BuiltinPluginService.STREAMPARK_MIGRATION);
        return sourceRepository.fetchJobs(requiredConnectionDetails()).stream()
                .map(job -> StreamParkSourceJobResponse.builder()
                        .jobName(job.getJobName())
                        .jobType(Integer.valueOf(2).equals(job.getSourceJobType()) ? "SQL" : "JAR")
                        .tags(job.getTags())
                        .description(job.getDescription())
                        .parallelism(job.getParallelism())
                        .build())
                .toList();
    }

    public StreamParkSourceRepository.ConnectionDetails requiredConnectionDetails() {
        StreamParkMigrationSource source = entity();
        if (source == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请先配置 StreamPark 数据库来源");
        }
        return new StreamParkSourceRepository.ConnectionDetails(
                source.getHost(), source.getPort(), source.getDatabaseName(), source.getUsername(),
                secretCipher.decrypt(source.getEncryptedPassword()));
    }

    private StreamParkMigrationSource entity() {
        return mapper.selectOne(new LambdaQueryWrapper<StreamParkMigrationSource>()
                .eq(StreamParkMigrationSource::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1"));
    }

    private static String normalizeHost(String value) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "数据库地址不能为空");
        }
        String host = value.trim();
        if (host.contains("://") || host.contains("/") || host.contains("?") || host.contains("#")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "数据库地址只需填写 Host 或域名");
        }
        return host;
    }

    private static String normalizeDatabase(String value) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "数据库名不能为空");
        }
        String database = value.trim();
        if (database.contains("/") || database.contains("?") || database.contains("#")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "数据库名不能包含连接参数或路径");
        }
        return database;
    }
}
