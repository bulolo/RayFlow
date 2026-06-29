package com.rayflow.flink.client;

import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.client.RestTemplate;

import java.util.Map;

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
        this.baseUrl = jobManagerUrl;
        this.restTemplate = new RestTemplate();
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
        Map<String, Object> body = Map.of(
            "target-directory", targetDir,
            "cancel-job", cancelJob
        );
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
}
