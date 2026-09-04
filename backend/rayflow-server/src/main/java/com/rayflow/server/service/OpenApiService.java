package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.OpenApiConfigMapper;
import com.rayflow.server.mapper.OpenApiKeyMapper;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.OpenApiConfig;
import com.rayflow.server.model.entity.OpenApiKey;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.request.system.OpenApiKeyRequest;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import com.rayflow.server.model.response.system.OpenApiConfigResponse;
import com.rayflow.server.model.response.system.OpenApiKeyCreatedResponse;
import com.rayflow.server.model.response.system.OpenApiKeyResponse;
import com.rayflow.server.model.response.system.OpenApiWorkspaceResponse;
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
    private static final int MAX_KEYS_PER_WORKSPACE = 20;
    private final OpenApiConfigMapper configMapper;
    private final OpenApiKeyMapper keyMapper;
    private final TenantMapper tenantMapper;
    private final FlinkJobMapper jobMapper;
    private final TenantAccessService tenantAccessService;
    private final FlinkJobRuntimeService flinkJobRuntimeService;

    public OpenApiConfigResponse current() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return response(findByTenant(tenantId), tenantMapper.selectById(tenantId), listKeys(tenantId));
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
        return response(config, tenantMapper.selectById(tenantId), listKeys(tenantId));
    }

    @Transactional
    public OpenApiKeyCreatedResponse createKey(OpenApiKeyRequest request) {
        tenantAccessService.requireCurrentTenantAdmin();
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        OpenApiConfig config = findByTenant(tenantId);
        if (config == null || !Boolean.TRUE.equals(config.getEnabled())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请先启用当前工作空间的开放 API");
        }
        String keyName = request.getKeyName().trim();
        List<OpenApiKey> keys = listKeyEntities(tenantId);
        if (keys.size() >= MAX_KEYS_PER_WORKSPACE) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "每个工作空间最多创建 20 把访问密钥");
        }
        if (keys.stream().anyMatch(key -> keyName.equalsIgnoreCase(key.getKeyName()))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "密钥名称已存在");
        }
        String apiKey = "rfk_" + Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes(32));
        OpenApiKey key = new OpenApiKey();
        key.setKeyName(keyName);
        key.setKeyPrefix(apiKey.substring(0, Math.min(12, apiKey.length())));
        key.setKeyHash(sha256(apiKey));
        key.setAllowJobOperations(Boolean.TRUE.equals(request.getAllowJobOperations()));
        key.setTenantId(tenantId);
        key.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        keyMapper.insert(key);
        return OpenApiKeyCreatedResponse.builder()
                .id(key.getId())
                .keyName(key.getKeyName())
                .keyPrefix(key.getKeyPrefix())
                .apiKey(apiKey)
                .allowJobOperations(Boolean.TRUE.equals(key.getAllowJobOperations()))
                .createdAt(key.getCreatedAt())
                .build();
    }

    @Transactional
    public void revokeKey(Long keyId) {
        tenantAccessService.requireCurrentTenantAdmin();
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        OpenApiKey key = keyMapper.selectOne(new LambdaQueryWrapper<OpenApiKey>()
                .eq(OpenApiKey::getId, keyId)
                .eq(OpenApiKey::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (key == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        keyMapper.deleteById(key.getId());
    }

    public OpenApiWorkspaceResponse workspace(String apiKey) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey, false);
        return OpenApiWorkspaceResponse.builder()
                .workspaceName(tenant.getTenantName())
                .workspaceSlug(tenant.getTenantSlug())
                .build();
    }

    public FlinkJobExportDocument exportJobs(String apiKey, String jobType) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey, false);
        var query = new LambdaQueryWrapper<FlinkJob>().eq(FlinkJob::getTenantId, tenant.getId())
                .orderByAsc(FlinkJob::getJobGroup, FlinkJob::getJobName).last("LIMIT 1000");
        if (jobType != null && !jobType.isBlank()) query.eq(FlinkJob::getJobType, jobType.trim().toUpperCase());
        List<FlinkJobExportDocument.JobDefinition> jobs = jobMapper.selectList(query).stream().map(this::definition).toList();
        return FlinkJobExportDocument.builder().kind(FlinkJobTransferService.DOCUMENT_KIND)
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION).sourceWorkspaceName(tenant.getTenantName())
                .sourceWorkspaceSlug(tenant.getTenantSlug()).jobs(jobs).build();
    }

    public FlinkJobResponse startJob(String apiKey, Long jobId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey, true);
        return FlinkJobResponse.from(flinkJobRuntimeService.startJobForTenant(jobId, tenant.getId()));
    }

    public void cancelJob(String apiKey, Long jobId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey, true);
        flinkJobRuntimeService.cancelJobForTenant(jobId, tenant.getId());
    }

    private Tenant requireAuthorizedWorkspace(String apiKey, boolean requireJobOperations) {
        if (apiKey == null || apiKey.isBlank()) throw new BusinessException(ResultCode.UNAUTHORIZED);
        OpenApiKey key = keyMapper.selectOne(new LambdaQueryWrapper<OpenApiKey>()
                .eq(OpenApiKey::getKeyHash, sha256(apiKey)).last("LIMIT 1"));
        if (key == null) throw new BusinessException(ResultCode.UNAUTHORIZED);
        OpenApiConfig config = findByTenant(key.getTenantId());
        if (config == null || !Boolean.TRUE.equals(config.getEnabled())) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        Tenant tenant = tenantMapper.selectById(key.getTenantId());
        if (tenant == null) throw new BusinessException(ResultCode.UNAUTHORIZED);
        if (requireJobOperations && !Boolean.TRUE.equals(key.getAllowJobOperations())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "当前访问密钥仅支持只读接口，请使用全部接口密钥");
        }
        return tenant;
    }

    private FlinkJobExportDocument.JobDefinition definition(FlinkJob job) {
        return FlinkJobExportDocument.JobDefinition.builder().id(job.getId())
                .jobName(job.getJobName()).jobGroup(job.getJobGroup())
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

    private List<OpenApiKey> listKeyEntities(Long tenantId) {
        return keyMapper.selectList(new LambdaQueryWrapper<OpenApiKey>()
                .eq(OpenApiKey::getTenantId, tenantId)
                .orderByDesc(OpenApiKey::getCreatedAt, OpenApiKey::getId));
    }

    private List<OpenApiKeyResponse> listKeys(Long tenantId) {
        return listKeyEntities(tenantId).stream().map(OpenApiKeyResponse::from).toList();
    }

    private static OpenApiConfigResponse response(OpenApiConfig config, Tenant tenant, List<OpenApiKeyResponse> keys) {
        return OpenApiConfigResponse.builder()
                .enabled(config != null && Boolean.TRUE.equals(config.getEnabled()))
                .workspaceName(tenant == null ? null : tenant.getTenantName())
                .workspaceSlug(tenant == null ? null : tenant.getTenantSlug())
                .keys(keys)
                .build();
    }

    private static byte[] randomBytes(int size) { byte[] value = new byte[size]; RANDOM.nextBytes(value); return value; }
    private static String sha256(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception exception) { throw new IllegalStateException(exception); }
    }
}
