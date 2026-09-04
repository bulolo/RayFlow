package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobComparisonSourceMapper;
import com.rayflow.server.model.entity.FlinkJobComparisonSource;
import com.rayflow.server.model.request.flink.FlinkJobComparisonSourceRequest;
import com.rayflow.server.model.response.flink.FlinkJobComparisonResponse;
import com.rayflow.server.model.response.flink.FlinkJobComparisonSourceResponse;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.model.response.system.OpenApiWorkspaceResponse;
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
public class FlinkJobComparisonSourceService {
    private static final HttpClient HTTP_CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    private final FlinkJobComparisonSourceMapper mapper;
    private final TenantAccessService tenantAccessService;
    private final SecretCipher secretCipher;
    private final ObjectMapper objectMapper;
    private final FlinkJobComparisonService comparisonService;
    private final BuiltinPluginService pluginService;

    public FlinkJobComparisonSourceResponse get() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        return FlinkJobComparisonSourceResponse.from(entity());
    }

    @Transactional
    public FlinkJobComparisonSourceResponse save(FlinkJobComparisonSourceRequest request) {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        tenantAccessService.requireCurrentTenantAdmin();
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJobComparisonSource value = entity();
        if (value == null) {
            value = new FlinkJobComparisonSource(); value.setTenantId(tenantId);
            value.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        }
        value.setSourceName(request.getSourceName().trim());
        value.setBaseUrl(normalizeBaseUrl(request.getBaseUrl()));
        if (StringUtils.hasText(request.getApiKey())) value.setEncryptedApiKey(secretCipher.encrypt(request.getApiKey().trim()));
        if (!StringUtils.hasText(value.getEncryptedApiKey())) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "首次配置必须填写访问密钥");
        OpenApiWorkspaceResponse workspace = fetchWorkspace(value);
        value.setWorkspaceName(workspace.getWorkspaceName());
        value.setWorkspaceSlug(workspace.getWorkspaceSlug());
        if (value.getId() == null) mapper.insert(value); else mapper.updateById(value);
        return FlinkJobComparisonSourceResponse.from(value);
    }

    @Transactional
    public void clear() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        tenantAccessService.requireCurrentTenantAdmin();
        FlinkJobComparisonSource value = entity();
        if (value != null) {
            mapper.deleteById(value.getId());
        }
    }

    public FlinkJobComparisonResponse compare() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        return comparisonService.compareDocument(fetch(requiredEntity()));
    }

    public FlinkJobExportDocument test() {
        pluginService.requireInstalled(BuiltinPluginService.JOB_DIFFERENCE_COMPARISON);
        return fetch(requiredEntity());
    }

    private FlinkJobExportDocument fetch(FlinkJobComparisonSource source) {
        return parseData(fetchData(source, "/api/open/v1/flink/jobs"), FlinkJobExportDocument.class);
    }

    private OpenApiWorkspaceResponse fetchWorkspace(FlinkJobComparisonSource source) {
        JsonNode data = fetchData(source, "/api/open/v1/workspace");
        String workspaceName = data.path("workspaceName").asText().trim();
        String workspaceSlug = data.path("workspaceSlug").asText().trim();
        if (!StringUtils.hasText(workspaceName) || workspaceName.length() > 128
                || !StringUtils.hasText(workspaceSlug) || workspaceSlug.length() > 64) {
            throw invalidSourceResponse();
        }
        return OpenApiWorkspaceResponse.builder()
                .workspaceName(workspaceName)
                .workspaceSlug(workspaceSlug)
                .build();
    }

    private JsonNode fetchData(FlinkJobComparisonSource source, String path) {
        HttpResponse<String> response;
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(source.getBaseUrl() + path)).timeout(Duration.ofSeconds(15))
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

    private <T> T parseData(JsonNode data, Class<T> type) {
        try {
            return objectMapper.treeToValue(data, type);
        } catch (JsonProcessingException exception) {
            throw invalidSourceResponse(exception);
        }
    }

    private FlinkJobComparisonSource entity() {
        return mapper.selectOne(new LambdaQueryWrapper<FlinkJobComparisonSource>()
                .eq(FlinkJobComparisonSource::getTenantId, tenantAccessService.requireCurrentTenantId()).last("LIMIT 1"));
    }

    private FlinkJobComparisonSource requiredEntity() {
        FlinkJobComparisonSource source = entity();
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
            case 403 -> "来源接口拒绝访问：访问密钥没有执行当前操作的权限";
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
