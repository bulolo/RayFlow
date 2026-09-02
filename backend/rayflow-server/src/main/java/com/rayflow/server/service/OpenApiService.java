package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.OpenApiConfigMapper;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.OpenApiConfig;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.model.response.system.OpenApiConfigResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;

@Service
@RequiredArgsConstructor
public class OpenApiService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final OpenApiConfigMapper configMapper;
    private final TenantMapper tenantMapper;
    private final FlinkJobMapper jobMapper;
    private final TenantAccessService tenantAccessService;

    public OpenApiConfigResponse current() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return response(findByTenant(tenantId), tenantMapper.selectById(tenantId), null);
    }

    @Transactional
    public OpenApiConfigResponse setEnabled(boolean enabled) {
        tenantAccessService.requireCurrentTenantAdmin();
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        OpenApiConfig config = findByTenant(tenantId);
        if (config == null) {
            config = new OpenApiConfig();
            config.setTenantId(tenantId);
            config.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
            config.setEnabled(enabled);
            configMapper.insert(config);
        } else {
            config.setEnabled(enabled);
            configMapper.updateById(config);
        }
        return response(config, tenantMapper.selectById(tenantId), null);
    }

    @Transactional
    public OpenApiConfigResponse rotateKey() {
        tenantAccessService.requireCurrentTenantAdmin();
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        OpenApiConfig config = findByTenant(tenantId);
        if (config == null) {
            config = new OpenApiConfig();
            config.setTenantId(tenantId);
            config.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
            config.setEnabled(true);
        }
        String apiKey = "rfk_" + Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes(32));
        config.setKeyPrefix(apiKey.substring(0, Math.min(12, apiKey.length())));
        config.setKeyHash(sha256(apiKey));
        if (config.getId() == null) configMapper.insert(config); else configMapper.updateById(config);
        return response(config, tenantMapper.selectById(tenantId), apiKey);
    }

    public FlinkJobExportDocument exportJobs(String workspaceSlug, String apiKey, String jobType) {
        if (apiKey == null || apiKey.isBlank()) throw new BusinessException(ResultCode.UNAUTHORIZED);
        OpenApiConfig config = configMapper.selectOne(new LambdaQueryWrapper<OpenApiConfig>()
                .eq(OpenApiConfig::getKeyHash, sha256(apiKey)).eq(OpenApiConfig::getEnabled, true).last("LIMIT 1"));
        if (config == null) throw new BusinessException(ResultCode.UNAUTHORIZED);
        Tenant tenant = tenantMapper.selectById(config.getTenantId());
        if (tenant == null || !tenant.getTenantSlug().equals(workspaceSlug)) throw new BusinessException(ResultCode.FORBIDDEN);
        var query = new LambdaQueryWrapper<FlinkJob>().eq(FlinkJob::getTenantId, tenant.getId())
                .orderByAsc(FlinkJob::getJobGroup, FlinkJob::getJobName).last("LIMIT 1000");
        if (jobType != null && !jobType.isBlank()) query.eq(FlinkJob::getJobType, jobType.trim().toUpperCase());
        List<FlinkJobExportDocument.JobDefinition> jobs = jobMapper.selectList(query).stream().map(this::definition).toList();
        return FlinkJobExportDocument.builder().kind(FlinkJobTransferService.DOCUMENT_KIND)
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION).sourceWorkspaceName(tenant.getTenantName())
                .sourceWorkspaceSlug(tenant.getTenantSlug()).jobs(jobs).build();
    }

    private FlinkJobExportDocument.JobDefinition definition(FlinkJob job) {
        return FlinkJobExportDocument.JobDefinition.builder().jobName(job.getJobName()).jobGroup(job.getJobGroup())
                .jobType(job.getJobType()).content(job.getContent()).parallelism(job.getParallelism())
                .mainClass(job.getMainClass()).args(job.getArgs()).jarUri(job.getJarUri())
                .executionMode(job.getExecutionMode()).flinkConfig(job.getFlinkConfig())
                .jobManagerMemory(job.getJobManagerMemory()).jobManagerCpu(job.getJobManagerCpu())
                .taskManagerMemory(job.getTaskManagerMemory()).taskManagerCpu(job.getTaskManagerCpu())
                .taskSlots(job.getTaskSlots()).build();
    }

    private OpenApiConfig findByTenant(Long tenantId) {
        return configMapper.selectOne(new LambdaQueryWrapper<OpenApiConfig>().eq(OpenApiConfig::getTenantId, tenantId).last("LIMIT 1"));
    }

    private static OpenApiConfigResponse response(OpenApiConfig config, Tenant tenant, String apiKey) {
        return OpenApiConfigResponse.builder()
                .enabled(config != null && Boolean.TRUE.equals(config.getEnabled()))
                .workspaceName(tenant == null ? null : tenant.getTenantName())
                .workspaceSlug(tenant == null ? null : tenant.getTenantSlug())
                .keyPrefix(config == null ? null : config.getKeyPrefix())
                .apiKey(apiKey)
                .build();
    }

    private static byte[] randomBytes(int size) { byte[] value = new byte[size]; RANDOM.nextBytes(value); return value; }
    private static String sha256(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception exception) { throw new IllegalStateException(exception); }
    }
}
