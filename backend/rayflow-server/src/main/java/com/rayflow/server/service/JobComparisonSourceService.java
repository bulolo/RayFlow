package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobComparisonSourceMapper;
import com.rayflow.server.model.entity.JobComparisonSource;
import com.rayflow.server.model.request.job.JobComparisonSourceRequest;
import com.rayflow.server.model.response.job.JobComparisonResponse;
import com.rayflow.server.model.response.job.JobComparisonSourceResponse;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import com.rayflow.server.model.response.job.JobImportResponse;
import com.rayflow.server.model.request.job.JobSourceNamesRequest;
import com.rayflow.server.service.FlinkClusterService;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

@Service @RequiredArgsConstructor
public class JobComparisonSourceService {
    private static final HttpClient HTTP_CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    private final JobComparisonSourceMapper mapper;
    private final TenantAccessService tenantAccessService;
    private final SecretCipher secretCipher;
    private final ObjectMapper objectMapper;
    private final JobComparisonService comparisonService;
    @jakarta.annotation.Resource
    private FlinkClusterService flinkClusterService;
    private final BuiltinPluginService pluginService;
    @jakarta.annotation.Resource
    private JobTransferService jobTransferService;

    public JobComparisonSourceResponse get() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        return JobComparisonSourceResponse.from(entity());
    }

    @Transactional
    public JobComparisonSourceResponse save(JobComparisonSourceRequest request) {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        tenantAccessService.requireCurrentTenantAdmin();
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        JobComparisonSource value = entity();
        if (value == null) {
            value = new JobComparisonSource(); value.setTenantId(tenantId);
            value.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        }
        value.setSourceName(request.getSourceName().trim());
        value.setBaseUrl(normalizeBaseUrl(request.getBaseUrl()));
        if (StringUtils.hasText(request.getApiKey())) value.setEncryptedApiKey(secretCipher.encrypt(request.getApiKey().trim()));
        if (!StringUtils.hasText(value.getEncryptedApiKey())) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "首次配置必须填写访问密钥");
        JobExportDocument document = fetch(value);
        String workspaceName = normalizedWorkspaceField(document.getSourceWorkspaceName(), 128);
        String workspaceSlug = normalizedWorkspaceField(document.getSourceWorkspaceSlug(), 64);
        value.setWorkspaceName(workspaceName);
        value.setWorkspaceSlug(workspaceSlug);
        if (value.getId() == null) mapper.insert(value); else mapper.updateById(value);
        return JobComparisonSourceResponse.from(value);
    }

    @Transactional
    public void clear() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        tenantAccessService.requireCurrentTenantAdmin();
        JobComparisonSource value = entity();
        if (value != null) {
            mapper.deleteById(value.getId());
        }
    }

    public JobComparisonResponse compare() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        return comparisonService.compareDocument(fetch(requiredEntity()));
    }

    public JobExportDocument test() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        return fetch(requiredEntity());
    }

    @Transactional
    public JobImportResponse importJobs(JobSourceNamesRequest request) {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        JobExportDocument source = fetch(requiredEntity());
        var wanted = request.getJobNames().stream().map(String::trim).collect(java.util.stream.Collectors.toSet());
        source.setJobs(source.getJobs().stream().filter(job -> wanted.contains(job.getJobName())).toList());
        if (request.getClusterId() != null) {
            var cluster = flinkClusterService.getRequiredForTenant(request.getClusterId(), tenantAccessService.requireCurrentTenantId());
            source.getJobs().forEach(job -> {
                if (job.getRuntime() == null) {
                    job.setRuntime(JobExportDocument.RuntimeReference.builder().name(cluster.getClusterName()).build());
                } else {
                    job.getRuntime().setName(cluster.getClusterName());
                }
                String clusterType = cluster.getClusterType() == null ? "" : cluster.getClusterType().toLowerCase(java.util.Locale.ROOT);
                String deploymentMode = cluster.getDeploymentMode() == null ? "" : cluster.getDeploymentMode().toLowerCase(java.util.Locale.ROOT);
                job.setExecutionMode("kubernetes".equals(clusterType) && "application".equals(deploymentMode)
                        ? "k8s-application" : "kubernetes".equals(clusterType) ? "k8s-session" : "standalone");
                if ("k8s-application".equals(job.getExecutionMode())) job.setSubmitType("K8S_APPLICATION");
                else if ("JAR".equalsIgnoreCase(job.getJobType())) job.setSubmitType("REST");
                else if (!"REST".equalsIgnoreCase(job.getSubmitType()) && !"SQL_GATEWAY".equalsIgnoreCase(job.getSubmitType())) job.setSubmitType("SQL_GATEWAY");
            });
        }
        source.getJobs().forEach(this::synchronizeSqlRuntimeMode);
        // Resources belong to the source workspace. Keep a JAR's original URI for later editing,
        // but do not let missing source-side JAR/dependency references block migration.
        source.getJobs().forEach(job -> {
            job.setMainJar(null);
            job.setDependencies(java.util.List.of());
        });
        if (source.getJobs().isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源中没有找到所选作业");
        }
        return jobTransferService.importJobs(source);
    }

    private void synchronizeSqlRuntimeMode(JobExportDocument.JobDefinition job) {
        if (!"SQL".equalsIgnoreCase(job.getJobType()) || job.getContent() == null) return;
        String mode = null;
        for (String statement : FlinkSqlStatementInspector.analyze(job.getContent()).statements()) {
            String value = FlinkSqlStatementInspector.setOptionValue(statement, "execution.runtime-mode");
            if (value != null) mode = value.trim();
        }
        if ("BATCH".equalsIgnoreCase(mode) || "STREAMING".equalsIgnoreCase(mode)) {
            job.setRuntimeMode(mode.toUpperCase(java.util.Locale.ROOT));
        }
    }

    private JobExportDocument fetch(JobComparisonSource source) {
        try {
            return objectMapper.treeToValue(fetchData(source), JobExportDocument.class);
        } catch (JsonProcessingException exception) {
            throw invalidSourceResponse(exception);
        }
    }

    private String normalizedWorkspaceField(String value, int maxLength) {
        if (!StringUtils.hasText(value) || value.trim().length() > maxLength) {
            throw invalidSourceResponse();
        }
        return value.trim();
    }

    private JsonNode fetchData(JobComparisonSource source) {
        HttpResponse<String> response;
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(source.getBaseUrl() + "/api/open/v1/jobs"))
                    .timeout(Duration.ofSeconds(15))
                    .header("X-RayFlow-API-Key", secretCipher.decrypt(source.getEncryptedApiKey())).GET().build();
            response = HTTP_CLIENT.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "连接来源接口被中断", exception);
        } catch (Exception exception) {
            throw new BusinessException(
                    ResultCode.BAD_REQUEST.getCode(),
                    connectionFailureMessage(source.getBaseUrl(), exception),
                    exception);
        }
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw sourceHttpError(response.statusCode());
        }
        try {
            JsonNode root = objectMapper.readTree(response.body());
            JsonNode data = root.get("data");
            if (root.path("code").asInt(-1) != 0 || data == null || data.isNull()) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), root.path("msg").asText("来源接口响应无效"));
            }
            return data;
        } catch (JsonProcessingException exception) {
            throw invalidSourceResponse(exception);
        }
    }

    private JobComparisonSource entity() {
        return mapper.selectOne(new LambdaQueryWrapper<JobComparisonSource>()
                .eq(JobComparisonSource::getTenantId, tenantAccessService.requireCurrentTenantId()).last("LIMIT 1"));
    }

    private JobComparisonSource requiredEntity() {
        JobComparisonSource source = entity();
        if (source == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请先配置来源开放接口");
        }
        return source;
    }
    private static String normalizeBaseUrl(String value) {
        URI uri;
        try { uri = URI.create(value.trim()); } catch (Exception exception) { throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "接口地址无效"); }
        if (!("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())) || uri.getHost() == null
                || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null
                || (StringUtils.hasText(uri.getPath()) && !"/".equals(uri.getPath()))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源服务地址只能填写协议和 Host/域名，不能包含 API 路径");
        }
        return value.trim().replaceAll("/+$", "");
    }

    private static String connectionFailureMessage(String baseUrl, Throwable exception) {
        String detail = null;
        Throwable cause = exception;
        while (cause != null) {
            if (StringUtils.hasText(cause.getMessage())) {
                detail = cause.getMessage();
            } else if (detail == null && StringUtils.hasText(cause.getClass().getSimpleName())) {
                detail = cause.getClass().getSimpleName();
            }
            cause = cause.getCause();
        }
        if (!StringUtils.hasText(detail)) {
            detail = "未知连接错误";
        }

        String host = URI.create(baseUrl).getHost();
        boolean loopback = "localhost".equalsIgnoreCase(host)
                || "127.0.0.1".equals(host)
                || "::1".equals(host);
        String hint = loopback
                ? "；当前地址使用 localhost/回环地址，在容器中会指向后端容器自身，"
                + "请改为后端容器可访问的地址（如 http://host.docker.internal:8080 或 http://nginx）"
                : "";
        return "无法连接来源接口（" + detail + "）" + hint;
    }

    private static BusinessException sourceHttpError(int statusCode) {
        String message = switch (statusCode) {
            case 401 -> "来源接口拒绝访问：访问密钥无效、已被吊销，或开放 API 未开启";
            case 403 -> "来源接口拒绝访问：请检查来源服务的访问策略";
            case 404 -> "来源接口不存在：请确认来源服务地址和版本";
            default -> "来源接口返回 HTTP " + statusCode;
        };
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }

    private static BusinessException invalidSourceResponse(Throwable cause) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源接口响应无效", cause);
    }

    private static BusinessException invalidSourceResponse() {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源接口响应无效");
    }
}
