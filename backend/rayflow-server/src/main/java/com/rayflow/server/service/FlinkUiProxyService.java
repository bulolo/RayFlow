package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class FlinkUiProxyService {

    private static final String UI_PREFIX = "/api/flink/jobs/";
    private static final Set<String> FORWARDED_REQUEST_HEADERS = Set.of(
            "accept", "accept-encoding", "accept-language", "if-modified-since", "if-none-match", "user-agent");
    private static final Set<String> FORWARDED_RESPONSE_HEADERS = Set.of(
            "cache-control", "content-encoding", "content-language", "content-type", "etag", "expires", "last-modified");

    private final FlinkJobService jobService;
    private final FlinkJobExecutionService executionService;
    private final FlinkClusterService clusterService;
    private final TenantAccessService tenantAccessService;
    private final K8sOperatorApplicationSubmitter submitter;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    public ResponseEntity<byte[]> proxy(Long jobId, HttpServletRequest request) {
        FlinkJob job = jobService.getById(jobId);
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        tenantAccessService.requireTenantAccess(job.getTenantId());

        FlinkJobExecution execution = currentExecution(job);
        Long clusterId = execution != null && execution.getRuntimeClusterId() != null
                ? execution.getRuntimeClusterId()
                : job.getClusterId();
        if (clusterId == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前作业没有可访问的 Flink UI");
        }
        FlinkCluster cluster = clusterService.getRequiredForTenant(clusterId, job.getTenantId());

        String proxyPrefix = UI_PREFIX + jobId + "/ui";
        String requestUri = request.getRequestURI();
        String upstreamPath = requestUri.startsWith(proxyPrefix)
                ? requestUri.substring(proxyPrefix.length())
                : "/";
        if (!StringUtils.hasText(upstreamPath)) {
            upstreamPath = "/";
        }
        String query = request.getQueryString();

        if (FlinkK8sMode.isApplication(cluster)) {
            String deploymentName = execution == null ? job.getK8sDeploymentName() : execution.getK8sDeploymentName();
            if (!StringUtils.hasText(deploymentName)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前作业没有可访问的 Flink UI");
            }
            try (var forward = submitter.openRestPortForward(cluster, deploymentName)) {
                return proxyTo(forward.baseUrl(), upstreamPath, query, proxyPrefix, request);
            }
        }
        if (!StringUtils.hasText(cluster.getAddress())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 运行时未配置 REST 地址");
        }
        return proxyTo(cluster.getAddress().trim().replaceAll("/+$", ""), upstreamPath, query, proxyPrefix, request);
    }

    public ResponseEntity<byte[]> proxyCluster(Long clusterId, HttpServletRequest request) {
        FlinkCluster cluster = clusterService.getById(clusterId);
        if (cluster == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        if (cluster.getTenantId() != null) {
            tenantAccessService.requireTenantAccess(cluster.getTenantId());
        }

        String proxyPrefix = "/api/flink/runtimes/" + clusterId + "/ui";
        String requestUri = request.getRequestURI();
        String upstreamPath = requestUri.startsWith(proxyPrefix)
                ? requestUri.substring(proxyPrefix.length())
                : "/";
        if (!StringUtils.hasText(upstreamPath)) {
            upstreamPath = "/";
        }
        String query = request.getQueryString();

        if (FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 模式没有常驻的 Flink UI，请在具体的 Flink 作业下查看");
        }
        if (!StringUtils.hasText(cluster.getAddress())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 运行时未配置 REST 地址");
        }
        return proxyTo(cluster.getAddress().trim().replaceAll("/+$", ""), upstreamPath, query, proxyPrefix, request);
    }

    private ResponseEntity<byte[]> proxyTo(
            String upstreamBase,
            String upstreamPath,
            String query,
            String proxyPrefix,
            HttpServletRequest request) {
        try {
            URI upstream = URI.create(upstreamBase + upstreamPath + (query == null ? "" : "?" + query));
            HttpRequest.Builder builder = HttpRequest.newBuilder(upstream)
                    .timeout(Duration.ofSeconds(120))
                    .GET();
            request.getHeaderNames().asIterator().forEachRemaining(name -> {
                if (FORWARDED_REQUEST_HEADERS.contains(name.toLowerCase())) {
                    builder.header(name, request.getHeader(name));
                }
            });
            HttpResponse<byte[]> response = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
            HttpHeaders headers = new HttpHeaders();
            response.headers().map().forEach((name, values) -> copyResponseHeader(headers, name, values));
            response.headers().firstValue("location").ifPresent(location ->
                    headers.set(HttpHeaders.LOCATION, rewriteLocation(proxyPrefix, location)));
            return ResponseEntity.status(response.statusCode()).headers(headers).body(response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink UI 代理请求被中断", e);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "访问 Flink UI 失败: " + e.getMessage(), e);
        }
    }

    private FlinkJobExecution currentExecution(FlinkJob job) {
        if (job.getCurrentExecutionId() != null) {
            FlinkJobExecution execution = executionService.getSummaryById(job.getCurrentExecutionId());
            if (execution != null && job.getId().equals(execution.getJobId())) {
                return execution;
            }
        }
        return executionService.listSummaryByJob(job.getId(), job.getTenantId(), 1).stream().findFirst().orElse(null);
    }

    private static void copyResponseHeader(HttpHeaders target, String name, List<String> values) {
        if (FORWARDED_RESPONSE_HEADERS.contains(name.toLowerCase())) {
            target.put(name, values);
        }
    }

    private static String rewriteLocation(String proxyPrefix, String location) {
        if (location.startsWith("/")) {
            return proxyPrefix + location;
        }
        return location;
    }
}
