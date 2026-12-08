package com.rayflow.server.service;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.OpenApiConfigMapper;
import com.rayflow.server.mapper.OpenApiKeyMapper;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.OpenApiConfig;
import com.rayflow.server.model.entity.OpenApiKey;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.request.system.OpenApiKeyRequest;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.job.JobResponse;
import com.rayflow.server.model.response.scheduler.SchedulerExecutionResponse;
import com.rayflow.server.model.response.system.OpenApiConfigResponse;
import com.rayflow.server.model.response.system.OpenApiKeyCreatedResponse;
import com.rayflow.server.model.response.system.OpenApiKeyResponse;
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
@lombok.extern.slf4j.Slf4j
@RequiredArgsConstructor
public class OpenApiService {
    public record AuditActor(Long tenantId, Long userId, String actorName) {
    }

    private record AuthorizedApiKey(OpenApiKey key, Tenant tenant) {
    }

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int MAX_KEYS_PER_WORKSPACE = 20;
    private final OpenApiConfigMapper configMapper;
    private final OpenApiKeyMapper keyMapper;
    private final TenantMapper tenantMapper;
    private final JobMapper jobMapper;
    private final TenantAccessService tenantAccessService;
    private final JobRuntimeService jobRuntimeService;
    private final SchedulerWorkflowExecutionService schedulerWorkflowExecutionService;
    private final com.rayflow.server.security.SecretCipher secretCipher;
    private final WorkspacePermissionService workspacePermissionService;

    public OpenApiConfigResponse current() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return response(findByTenant(tenantId), tenantMapper.selectById(tenantId), listKeys(tenantId));
    }

    @Transactional
    public OpenApiConfigResponse setEnabled(boolean enabled) {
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
        key.setEncryptedApiKey(secretCipher.encrypt(apiKey));
        key.setTenantId(tenantId);
        key.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        keyMapper.insert(key);
        return OpenApiKeyCreatedResponse.builder()
                .id(key.getId())
                .keyName(key.getKeyName())
                .keyPrefix(key.getKeyPrefix())
                .apiKey(apiKey)
                .createdAt(key.getCreatedAt())
                .build();
    }

    @Transactional
    public void revokeKey(Long keyId) {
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

    public JobExportDocument exportJobs(String apiKey, String jobType) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey);
        var query = new LambdaQueryWrapper<Job>().eq(Job::getTenantId, tenant.getId())
                .orderByAsc(Job::getJobGroup, Job::getJobName).last("LIMIT 1000");
        if (jobType != null && !jobType.isBlank()) query.eq(Job::getJobType, JobTypeCompatibility.normalizeType(jobType.trim().toUpperCase(java.util.Locale.ROOT)));
        List<JobExportDocument.JobDefinition> jobs = jobMapper.selectList(query).stream().map(this::definition).toList();
        return JobExportDocument.builder().kind(JobTransferService.DOCUMENT_KIND)
                .schemaVersion(JobTransferService.SCHEMA_VERSION).sourceWorkspaceName(tenant.getTenantName())
                .sourceWorkspaceSlug(tenant.getTenantSlug()).jobs(jobs).build();
    }

    public JobResponse startJob(String apiKey, Long jobId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey);
        return JobResponse.from(jobRuntimeService.startJobForTenant(jobId, tenant.getId()));
    }

    public void cancelJob(String apiKey, Long jobId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey);
        jobRuntimeService.cancelJobForTenant(jobId, tenant.getId());
    }

    public JobResponse getJobStatus(String apiKey, Long jobId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey);
        return JobResponse.from(jobRuntimeService.getJobStatusForTenant(jobId, tenant.getId()));
    }

    public SchedulerExecutionResponse startSchedulerWorkflow(String apiKey, Long workflowId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey);
        return schedulerWorkflowExecutionService.runWorkflowForTenant(workflowId, tenant.getId());
    }

    public SchedulerExecutionResponse cancelSchedulerExecution(String apiKey, Long executionId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey);
        return schedulerWorkflowExecutionService.cancelExecutionForTenant(executionId, tenant.getId());
    }

    public SchedulerExecutionResponse getSchedulerExecutionStatus(String apiKey, Long executionId) {
        Tenant tenant = requireAuthorizedWorkspace(apiKey);
        return schedulerWorkflowExecutionService.getExecutionStatusForTenant(executionId, tenant.getId());
    }

    public AuditActor resolveAuditActor(String apiKey) {
        AuthorizedApiKey authorized = findAuthorizedApiKey(apiKey);
        if (authorized == null) return null;
        return new AuditActor(authorized.tenant().getId(), authorized.key().getCreatedBy(),
                "API 密钥：" + authorized.key().getKeyName());
    }

    private Tenant requireAuthorizedWorkspace(String apiKey) {
        AuthorizedApiKey authorized = findAuthorizedApiKey(apiKey);
        if (authorized == null) throw new BusinessException(ResultCode.UNAUTHORIZED);
        return authorized.tenant();
    }

    private AuthorizedApiKey findAuthorizedApiKey(String apiKey) {
        if (apiKey == null || apiKey.isBlank()) return null;
        OpenApiKey key = keyMapper.selectOne(new LambdaQueryWrapper<OpenApiKey>()
                .eq(OpenApiKey::getKeyHash, sha256(apiKey)).last("LIMIT 1"));
        if (key == null) return null;
        OpenApiConfig config = findByTenant(key.getTenantId());
        if (config == null || !Boolean.TRUE.equals(config.getEnabled())) return null;
        Tenant tenant = tenantMapper.selectById(key.getTenantId());
        return tenant == null ? null : new AuthorizedApiKey(key, tenant);
    }

    private JobExportDocument.JobDefinition definition(Job job) {
        return JobExportDocument.JobDefinition.builder()
                .jobName(job.getJobName()).jobGroup(job.getJobGroup())
                .jobType(job.getJobType()).content(job.getContent()).generateLineage(job.getGenerateLineage())
                .shellWorkingDirectory(job.getShellWorkingDirectory())
                .databaseSqlStatementType(job.getDatabaseSqlStatementType())
                .databaseSqlResultAssertions(job.getDatabaseSqlResultAssertions())
                .databaseSqlAssertionLogic(job.getDatabaseSqlAssertionLogic())
                .runtimeMode(job.getRuntimeMode())
                .description(job.getDescription()).jobTags(job.getJobTags()).docUrl(job.getDocUrl())
                .alertRule(job.getAlertRule()).alertRecipients(job.getAlertRecipients())
                .parallelism(job.getParallelism())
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
        boolean includeSecret = workspacePermissionService.hasPermission("open-api:manage");
        return listKeyEntities(tenantId).stream().map(key -> {
            OpenApiKeyResponse response = OpenApiKeyResponse.from(key);
            if (includeSecret && key.getEncryptedApiKey() != null) {
                try {
                    response.setApiKey(secretCipher.decrypt(key.getEncryptedApiKey()));
                } catch (BusinessException exception) {
                    log.warn("Unable to decrypt open API key: id={}, tenantId={}", key.getId(), tenantId);
                }
            }
            return response;
        }).toList();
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
