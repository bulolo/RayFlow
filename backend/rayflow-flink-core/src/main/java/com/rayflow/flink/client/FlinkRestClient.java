package com.rayflow.flink.client;

import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

import java.net.URI;
import java.util.Map;
import java.util.LinkedHashMap;

/**
 * Flink REST API 客户端
 * 封装对 Flink JobManager REST API 的调用
 */
@Slf4j
@Data
public class FlinkRestClient {

    private final String baseUrl;
    private final RestTemplate restTemplate;

    public FlinkRestClient(String jobManagerUrl) {
        this(jobManagerUrl, 3000, 10000);
    }

    public FlinkRestClient(String jobManagerUrl, int connectTimeoutMs, int readTimeoutMs) {
        this.baseUrl = normalizeBaseUrl(jobManagerUrl);
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(connectTimeoutMs);
        requestFactory.setReadTimeout(readTimeoutMs);
        this.restTemplate = new RestTemplate(requestFactory);
    }

    /**
     * 获取集群概览
     * GET /overview
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> getOverview() {
        String url = baseUrl + "/overview";
        log.debug("Flink REST: GET {}", url);
        return restTemplate.getForObject(url, Map.class);
    }

    /**
     * 获取所有作业列表
     * GET /jobs/overview
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> getJobsOverview() {
        String url = baseUrl + "/jobs/overview";
        log.debug("Flink REST: GET {}", url);
        return restTemplate.getForObject(url, Map.class);
    }

    /**
     * 获取作业详情
     * GET /jobs/:jobId
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> getJobDetail(String jobId) {
        String url = baseUrl + "/jobs/" + jobId;
        log.debug("Flink REST: GET {}", url);
        return restTemplate.getForObject(url, Map.class);
    }

    /**
     * 取消作业
     * PATCH /jobs/:jobId
     */
    public void cancelJob(String jobId) {
        String url = baseUrl + "/jobs/" + jobId;
        log.info("Flink REST: PATCH {} (cancel)", url);
        restTemplate.patchForObject(url, null, Void.class);
    }

    /**
     * 触发 Savepoint
     * POST /jobs/:jobId/savepoints
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> triggerSavepoint(String jobId, String targetDir, boolean cancelJob) {
        String url = baseUrl + "/jobs/" + jobId + "/savepoints";
        Map<String, Object> body = new LinkedHashMap<>();
        if (targetDir != null && !targetDir.isBlank()) {
            body.put("target-directory", targetDir);
        }
        body.put("cancel-job", cancelJob);
        log.info("Flink REST: POST {} (savepoint)", url);
        return restTemplate.postForObject(url, body, Map.class);
    }

    /**
     * 获取 TaskManager 列表
     * GET /taskmanagers
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> getTaskManagers() {
        String url = baseUrl + "/taskmanagers";
        log.debug("Flink REST: GET {}", url);
        return restTemplate.getForObject(url, Map.class);
    }

    /**
     * 健康检查
     */
    public boolean isHealthy() {
        try {
            getOverview();
            return true;
        } catch (Exception e) {
            log.warn("Flink cluster unreachable: {}", baseUrl);
            return false;
        }
    }

    private static String normalizeBaseUrl(String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Flink JobManager URL is required");
        }
        URI uri = URI.create(value.trim());
        String scheme = uri.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
            throw new IllegalArgumentException("Flink JobManager URL must use http or https");
        }
        if (uri.getHost() == null || uri.getHost().isBlank()) {
            throw new IllegalArgumentException("Flink JobManager URL must include a host");
        }
        if (uri.getUserInfo() != null) {
            throw new IllegalArgumentException("Flink JobManager URL must not include user info");
        }
        String normalized = uri.toString();
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }
}
