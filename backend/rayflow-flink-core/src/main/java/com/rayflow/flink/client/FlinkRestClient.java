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

    /**
     * 上传 JAR 包
     * POST /jars/upload
     */
    @SuppressWarnings("unchecked")
    public String uploadJar(java.io.File jarFile) {
        String url = baseUrl + "/jars/upload";
        log.info("Flink REST: POST {} (upload jar={})", url, jarFile.getName());
        org.springframework.http.HttpHeaders headers = new org.springframework.http.HttpHeaders();
        headers.setContentType(org.springframework.http.MediaType.MULTIPART_FORM_DATA);
        org.springframework.util.MultiValueMap<String, Object> body = new org.springframework.util.LinkedMultiValueMap<>();
        body.add("jarfile", new org.springframework.core.io.FileSystemResource(jarFile));
        org.springframework.http.HttpEntity<org.springframework.util.MultiValueMap<String, Object>> requestEntity = 
                new org.springframework.http.HttpEntity<>(body, headers);
        Map<String, Object> response = restTemplate.postForObject(url, requestEntity, Map.class);
        if (response != null && "success".equalsIgnoreCase(String.valueOf(response.get("status")))) {
            String filename = (String) response.get("filename");
            return new java.io.File(filename).getName();
        }
        throw new RuntimeException("Failed to upload JAR to Flink JobManager: " + response);
    }

    /**
     * 运行已上传的 JAR 包
     * POST /jars/:jarId/run
     */
    @SuppressWarnings("unchecked")
    public String runJar(String jarId, String entryClass, String programArgs, Integer parallelism, String savepointPath) {
        String url = baseUrl + "/jars/" + jarId + "/run";
        log.info("Flink REST: POST {} (run jar)", url);
        Map<String, Object> body = new LinkedHashMap<>();
        if (entryClass != null && !entryClass.isBlank()) {
            body.put("entryClass", entryClass);
        }
        if (programArgs != null && !programArgs.isBlank()) {
            body.put("programArgs", programArgs);
        }
        if (parallelism != null) {
            body.put("parallelism", parallelism);
        }
        if (savepointPath != null && !savepointPath.isBlank()) {
            body.put("savepointPath", savepointPath);
        }
        Map<String, Object> response = restTemplate.postForObject(url, body, Map.class);
        if (response != null && response.containsKey("jobid")) {
            return (String) response.get("jobid");
        }
        throw new RuntimeException("Failed to run JAR on Flink JobManager: " + response);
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
