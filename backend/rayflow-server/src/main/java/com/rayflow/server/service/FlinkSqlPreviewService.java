package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.config.properties.RayflowPreviewProperties;
import com.rayflow.server.model.request.flink.FlinkSqlPreviewRequest;
import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import com.rayflow.server.service.submit.SqlRunnerJarResolver;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.ArrayList;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkSqlPreviewService {

    private static final int DEFAULT_PREVIEW_LIMIT = 50;
    private static final int MAX_PREVIEW_LIMIT = 200;
    private static final long TERMINAL_PREVIEW_RETENTION_MS = TimeUnit.MINUTES.toMillis(10);
    private static final String SQL_RUNNER_MAIN_CLASS = "com.rayflow.flink.sqlrunner.RayFlowSqlRunner";
    private static final String PREVIEW_ACCUMULATOR_NAME = "rayflow.preview.result";
    private static final Pattern TEMPORARY_FUNCTION_DDL = Pattern.compile(
            "(?is)^CREATE\\s+TEMPORARY(?:\\s+SYSTEM)?\\s+FUNCTION\\b");

    private final FlinkClusterService flinkClusterService;
    private final VariableService variableService;
    private final FlinkSqlGatewayPreviewService flinkSqlGatewayPreviewService;
    private final JobDependencyValidator dependencyValidator;
    private final FlinkJarResourceService flinkJarResourceService;
    private final TenantAccessService tenantAccessService;
    private final SystemDefaultsService systemDefaultsService;
    private final SqlRunnerJarResolver sqlRunnerJarResolver;
    private final RayflowFlinkProperties flinkProperties;
    private final RayflowPreviewProperties previewProperties;
    private final ObjectMapper objectMapper;
    private final FlinkSqlPreviewResultStore previewResultStore;
    private final PreviewCallbackTokenProvider previewCallbackTokenProvider;
    private final ConcurrentHashMap<RunnerJarCacheKey, String> runnerJarIds = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ActivePreview> activePreviews = new ConcurrentHashMap<>();
    private final java.util.Set<String> timedOutPreviews = ConcurrentHashMap.newKeySet();
    private ScheduledExecutorService previewTimeoutScheduler;

    @PostConstruct
    void startPreviewTimeoutScheduler() {
        previewTimeoutScheduler = Executors.newSingleThreadScheduledExecutor(runnable -> {
            Thread thread = new Thread(runnable, "flink-preview-timeout");
            thread.setDaemon(true);
            return thread;
        });
    }

    @PreDestroy
    void stopPreviewTimeoutScheduler() {
        if (previewTimeoutScheduler != null) {
            previewTimeoutScheduler.shutdownNow();
        }
    }

    public FlinkSqlPreviewResponse executePreview(FlinkSqlPreviewRequest request) {
        var defaults = systemDefaultsService.getCurrentTenantDefaults();
        if (request.getParallelism() == null) request.setParallelism(defaults.getPreviewParallelism());
        if (request.getTimeoutSeconds() == null) request.setTimeoutSeconds(defaults.getPreviewTimeoutSeconds());
        FlinkCluster cluster = flinkClusterService.getRequired(request.getClusterId());
        request.setSql(variableService.renderSqlForCurrentTenant(request.getSql()));
        validatePreviewRuntimeMode(request);
        FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(request.getSql());
        if (analysis.statements().isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 内容不能为空");
        }

        String lastStmt = analysis.statements().get(analysis.statements().size() - 1);
        boolean temporaryFunctionPreview = !analysis.hasInsert()
                && isRunnerPreviewQueryLike(lastStmt)
                && analysis.statements().stream().anyMatch(statement -> TEMPORARY_FUNCTION_DDL.matcher(statement).find());
        List<FlinkJarResource> dependencies = resolvePreviewDependencies(request, cluster, temporaryFunctionPreview);

        int limit = normalizeLimit(request.getLimit());
        if (analysis.hasInsert() || (isRunnerPreviewQueryLike(lastStmt) && !temporaryFunctionPreview)) {
            return executeRunnerPreview(cluster, request, analysis, limit, dependencies);
        }
        if (isGatewayPreviewQueryLike(lastStmt) || temporaryFunctionPreview) {
            return flinkSqlGatewayPreviewService.execute(cluster, analysis, limit, dependencies, previewTimeoutMs(request));
        }
        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                "查询预览当前仅支持 SELECT / WITH / VALUES / TABLE / SHOW / DESC / DESCRIBE / EXPLAIN，或单条 INSERT INTO ... SELECT ...。当前最后一条语句为: " + FlinkSqlStatementInspector.statementType(lastStmt)
        );
    }

    private FlinkSqlPreviewResponse executeRunnerPreview(
            FlinkCluster cluster,
            FlinkSqlPreviewRequest request,
            FlinkSqlStatementInspector.SqlAnalysis analysis,
            int targetLimit,
            List<FlinkJarResource> dependencies
    ) {
        String lastStmt = analysis.statements().get(analysis.statements().size() - 1);
        if (analysis.hasInsert() && !analysis.singleInsert()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "查询预览当前仅支持单条 INSERT INTO ... SELECT ...");
        }
        if (!analysis.hasInsert() && !isRunnerPreviewQueryLike(lastStmt)) {
            throw new BusinessException(
                    ResultCode.BAD_REQUEST.getCode(),
                    "查询预览当前仅支持 SELECT / WITH / VALUES / TABLE，或单条 INSERT INTO ... SELECT ..."
            );
        }

        FlinkRestClient restClient = new FlinkRestClient(
                cluster.getAddress(),
                flinkProperties.restConnectTimeoutMs(),
                flinkProperties.restReadTimeoutMs());
        if (!restClient.isHealthy()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 运行时连接失败，请检查运行时地址或状态: " + cluster.getAddress());
        }

        String jobId = null;
        String previewId = null;
        try {
            File runnerJar = sqlRunnerJarResolver.resolve();
            RunnerJarCacheKey runnerJarKey = RunnerJarCacheKey.from(cluster.getAddress(), runnerJar);
            String jarId = getCachedRunnerJarId(restClient, runnerJarKey, runnerJar);
            previewId = previewResultStore.create(previewTimeoutMs(request), isStreaming(request));
            try {
                jobId = runJarWithArgs(restClient, jarId, request, targetLimit, dependencies, previewId);
            } catch (org.springframework.web.client.HttpClientErrorException.NotFound runError) {
                // Only retry a missing cached JAR; an ambiguous timeout may already have started a job.
                String refreshedJarId = refreshCachedRunnerJarId(restClient, runnerJarKey, runnerJar, jarId);
                jobId = runJarWithArgs(restClient, refreshedJarId, request, targetLimit, dependencies, previewId);
            }

            activePreviews.put(jobId, new ActivePreview(
                    tenantAccessService.requireCurrentTenantId(), cluster.getId(), previewId));
            if (isStreaming(request)) {
                return emptyRunningResponse(jobId, analysis.hasInsert() ? "SINK_TABLE" : "TABLE");
            }
            scheduleBatchPreviewTimeout(jobId, restClient, previewTimeoutMs(request));
            return emptyRunningResponse(jobId, analysis.hasInsert() ? "SINK_TABLE" : "TABLE");
        } catch (BusinessException e) {
            cancelPreviewIfActive(jobId, restClient);
            previewResultStore.remove(previewId);
            throw e;
        } catch (Exception e) {
            cancelPreviewIfActive(jobId, restClient);
            previewResultStore.remove(previewId);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "查询预览提交失败: " + FlinkErrorParser.parse(e), e);
        }
    }

    private String getCachedRunnerJarId(FlinkRestClient restClient, RunnerJarCacheKey runnerJarKey, File runnerJar) {
        return runnerJarIds.computeIfAbsent(runnerJarKey, ignored -> restClient.uploadJar(runnerJar));
    }

    private String refreshCachedRunnerJarId(
            FlinkRestClient restClient,
            RunnerJarCacheKey runnerJarKey,
            File runnerJar,
            String staleJarId
    ) {
        runnerJarIds.remove(runnerJarKey, staleJarId);
        String refreshedJarId = restClient.uploadJar(runnerJar);
        runnerJarIds.put(runnerJarKey, refreshedJarId);
        return refreshedJarId;
    }

    private String runJarWithArgs(
            FlinkRestClient restClient,
            String jarId,
            FlinkSqlPreviewRequest request,
            int targetLimit,
            List<FlinkJarResource> dependencies,
            String previewId
    ) {
        String sqlBase64 = Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(request.getSql().getBytes(StandardCharsets.UTF_8));
        String jobNameBase64 = Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(normalizePreviewJobName(request.getJobName()).getBytes(StandardCharsets.UTF_8));

        int parallelism = request.getParallelism();
        String programArgs = "--sql-base64 " + sqlBase64
                + " --job-name-base64 " + jobNameBase64
                + " --parallelism " + parallelism
                + " --preview true"
                + " --preview-limit " + targetLimit
                + " --preview-runtime-mode " + (isStreaming(request) ? "STREAMING" : "BATCH")
                + " --preview-callback-url-base64 " + encodeArgument(callbackUrl(previewId))
                + " --preview-callback-token-base64 " + encodeArgument(previewCallbackTokenProvider.token());

        LinkedHashSet<String> pipelineJars = new LinkedHashSet<>();
        dependencies.stream().map(FlinkJarResource::getStorageUri).forEach(pipelineJars::add);
        Map<String, String> flinkConfiguration = new java.util.LinkedHashMap<>();
        flinkConfiguration.put("restart-strategy.type", "none");
        if (!pipelineJars.isEmpty()) {
            flinkConfiguration.put("pipeline.jars", String.join(";", pipelineJars));
        }

        return restClient.runJar(
                jarId,
                SQL_RUNNER_MAIN_CLASS,
                programArgs,
                parallelism,
                null,
                flinkConfiguration
        );
    }

    private List<FlinkJarResource> resolvePreviewDependencies(
            FlinkSqlPreviewRequest request, FlinkCluster cluster, boolean temporaryFunctionPreview) {
        Job previewJob = new Job();
        previewJob.setJobType("SQL");
        previewJob.setJobName(request.getJobName());
        previewJob.setContent(request.getSql());
        previewJob.setDependencyRefs(request.getDependencyRefs());
        previewJob.setTenantId(tenantAccessService.requireCurrentTenantId());
        if (temporaryFunctionPreview && "RUNTIME_MANAGED".equalsIgnoreCase(cluster.getJarBaseline())) {
            List<FlinkJarResource> resources = flinkJarResourceService.resolveActiveResourcesForTenant(
                    previewJob.getDependencyRefs(), previewJob.getTenantId());
            flinkJarResourceService.validateFlinkCompatibility(resources, cluster.getFlinkVersion());
            return resources;
        }
        return dependencyValidator.validateStandaloneJobResources(previewJob, cluster);
    }

    private static long previewTimeoutMs(FlinkSqlPreviewRequest request) {
        return request.getTimeoutSeconds() * 1000L;
    }

    private void scheduleBatchPreviewTimeout(String jobId, FlinkRestClient restClient, long timeoutMs) {
        previewTimeoutScheduler.schedule(() -> {
            if (!activePreviews.containsKey(jobId)) return;
            try {
                if (!isTerminal(restClient.getJobState(jobId))) {
                    timedOutPreviews.add(jobId);
                    restClient.cancelJob(jobId);
                    log.info("Batch preview timed out and was canceled: {}", jobId);
                }
            } catch (Exception e) {
                timedOutPreviews.remove(jobId);
                log.warn("Failed to cancel timed-out preview job {}: {}", jobId, e.getMessage());
            }
        }, timeoutMs, TimeUnit.MILLISECONDS);
        previewTimeoutScheduler.schedule(() -> cleanupCompletedBatchPreview(jobId, restClient),
                timeoutMs + TERMINAL_PREVIEW_RETENTION_MS, TimeUnit.MILLISECONDS);
    }

    private void cleanupCompletedBatchPreview(String jobId, FlinkRestClient restClient) {
        if (!activePreviews.containsKey(jobId)) return;
        try {
            if (isTerminal(restClient.getJobState(jobId))) {
                ActivePreview completed = activePreviews.remove(jobId);
                deletePreviewResult(completed);
                timedOutPreviews.remove(jobId);
                return;
            }
            restClient.cancelJob(jobId);
        } catch (Exception e) {
            log.warn("Failed to clean up expired batch preview {}: {}", jobId, e.getMessage());
        }
        previewTimeoutScheduler.schedule(() -> cleanupCompletedBatchPreview(jobId, restClient),
                TimeUnit.MINUTES.toMillis(1), TimeUnit.MILLISECONDS);
    }

    public FlinkSqlPreviewResponse getPreview(Long clusterId, String jobId) {
        FlinkCluster cluster = requireActivePreview(clusterId, jobId);
        FlinkRestClient restClient = new FlinkRestClient(
                cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs());
        String state = restClient.getJobState(jobId);
        FlinkSqlPreviewResponse response = null;
        try {
            response = readPreviewResult(activePreviews.get(jobId));
            if (response == null) response = readPreviewAccumulator(jobId, restClient);
        } catch (Exception e) {
            log.debug("Preview accumulator is not available yet for job {}: {}", jobId, e.getMessage());
        }
        if (response == null) {
            response = emptyRunningResponse(jobId, "TABLE");
        }
        response.setJobId(jobId);
        response.setStatus(state == null ? "UNKNOWN" : state);
        if (timedOutPreviews.contains(jobId)) {
            response.setMessage("预览超时，作业已停止");
        } else if ("FAILED".equalsIgnoreCase(state)) {
            String failure = restClient.getJobExceptionLog(jobId);
            response.setMessage(failure == null || failure.isBlank()
                    ? "调试作业运行失败"
                    : FlinkErrorParser.parse(new RuntimeException(failure)));
        } else {
            response.setMessage(previewMessage(response, state));
        }
        if (isTerminal(state)) {
            ActivePreview completed = activePreviews.remove(jobId);
            deletePreviewResult(completed);
            timedOutPreviews.remove(jobId);
        }
        return response;
    }

    public FlinkSqlPreviewResponse stopPreview(Long clusterId, String jobId) {
        ActivePreview preview = activePreviews.get(jobId);
        FlinkCluster cluster = requireActivePreview(clusterId, jobId);
        FlinkRestClient restClient = new FlinkRestClient(
                cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs());
        String state = restClient.getJobState(jobId);
        if (!isTerminal(state)) {
            restClient.cancelJob(jobId);
            state = "CANCELED";
        }
        FlinkSqlPreviewResponse response;
        try {
            response = readPreviewResult(preview);
            if (response == null) response = readPreviewAccumulator(jobId, restClient);
        } catch (Exception ignored) {
            response = null;
        }
        if (response == null) response = emptyRunningResponse(jobId, "TABLE");
        response.setJobId(jobId);
        response.setStatus(state);
        response.setMessage("调试作业已停止");
        activePreviews.remove(jobId);
        deletePreviewResult(preview);
        timedOutPreviews.remove(jobId);
        return response;
    }

    private FlinkCluster requireActivePreview(Long clusterId, String jobId) {
        ActivePreview preview = activePreviews.get(jobId);
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        if (preview == null || !preview.tenantId().equals(tenantId) || !preview.clusterId().equals(clusterId)) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "调试作业不存在或已过期");
        }
        return flinkClusterService.getRequired(clusterId);
    }

    private FlinkSqlPreviewResponse emptyRunningResponse(String jobId, String previewType) {
        FlinkSqlPreviewResponse response = new FlinkSqlPreviewResponse();
        response.setPreviewType(previewType);
        response.setColumns(new ArrayList<>());
        response.setData(new ArrayList<>());
        response.setChangeLog(new ArrayList<>());
        response.setEventCount(0L);
        response.setTruncated(false);
        response.setJobId(jobId);
        response.setStatus("RUNNING");
        response.setMessage("运行中，正在等待首条数据");
        return response;
    }

    private String previewMessage(FlinkSqlPreviewResponse response, String state) {
        if ("RUNNING".equalsIgnoreCase(state)) {
            long count = response.getEventCount() == null ? 0 : response.getEventCount();
            return count == 0 ? "运行中，正在等待首条数据" : "运行中，已接收 " + count + " 个变更事件";
        }
        return "FINISHED".equalsIgnoreCase(state) ? "调试作业已完成" : "调试作业状态: " + state;
    }

    static void validatePreviewRuntimeMode(FlinkSqlPreviewRequest request) {
        String sqlMode = null;
        for (String statement : FlinkSqlStatementInspector.splitStatements(request.getSql())) {
            String mode = FlinkSqlStatementInspector.setOptionValue(statement, "execution.runtime-mode");
            if (mode != null) sqlMode = mode;
        }
        if (sqlMode != null && !sqlMode.equalsIgnoreCase(request.getRuntimeMode())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "SQL SET 的运行模式与预览运行模式不一致，请同步运行模式后再预览");
        }
    }

    private boolean isStreaming(FlinkSqlPreviewRequest request) {
        return "STREAMING".equalsIgnoreCase(request.getRuntimeMode());
    }

    private boolean isTerminal(String state) {
        return state != null && List.of("FINISHED", "FAILED", "CANCELED", "SUSPENDED")
                .contains(state.toUpperCase());
    }

    private void cancelPreviewIfActive(String jobId, FlinkRestClient restClient) {
        if (jobId == null || jobId.isBlank()) {
            return;
        }
        try {
            String state = restClient.getJobState(jobId);
            if (!isTerminal(state)) {
                restClient.cancelJob(jobId);
            }
        } catch (Exception e) {
            log.warn("Failed to clean up preview job {}: {}", jobId, e.getMessage());
        } finally {
            ActivePreview preview = activePreviews.remove(jobId);
            deletePreviewResult(preview);
            timedOutPreviews.remove(jobId);
        }
    }

    private FlinkSqlPreviewResponse readPreviewResult(ActivePreview preview) {
        if (preview == null) return null;
        return previewResultStore.get(preview.previewId());
    }

    private void deletePreviewResult(ActivePreview preview) {
        if (preview != null) previewResultStore.remove(preview.previewId());
    }

    private String callbackUrl(String previewId) {
        String baseUrl = previewProperties.callbackBaseUrl();
        if (baseUrl == null || baseUrl.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未配置外部 Flink 可访问的预览采集地址");
        }
        return baseUrl.replaceAll("/+$", "") + "/internal/flink/sql-preview-results/" + previewId;
    }

    private String encodeArgument(String value) {
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(value.getBytes(StandardCharsets.UTF_8));
    }

    @SuppressWarnings("unchecked")
    private FlinkSqlPreviewResponse readPreviewAccumulator(String jobId, FlinkRestClient restClient) {
        Map<String, Object> response = restClient.getJobAccumulators(jobId);
        return parsePreviewAccumulator(response, objectMapper);
    }

    @SuppressWarnings("unchecked")
    static FlinkSqlPreviewResponse parsePreviewAccumulator(Map<String, Object> response, ObjectMapper objectMapper) {
        Object rawAccumulators = response == null ? null : response.get("user-task-accumulators");
        if (!(rawAccumulators instanceof List<?> accumulators)) {
            return null;
        }
        for (Object item : accumulators) {
            if (!(item instanceof Map<?, ?> accumulator)
                    || !PREVIEW_ACCUMULATOR_NAME.equals(String.valueOf(accumulator.get("name")))) {
                continue;
            }
            Object value = accumulator.get("value");
            if (value == null || String.valueOf(value).isBlank()) {
                return null;
            }
            try {
                return objectMapper.readValue(String.valueOf(value), FlinkSqlPreviewResponse.class);
            } catch (Exception e) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "无法解析 Flink 预览结果: " + e.getMessage(), e);
            }
        }
        return null;
    }

    private int normalizeLimit(Integer limit) {
        if (limit == null || limit <= 0) {
            return DEFAULT_PREVIEW_LIMIT;
        }
        return Math.min(limit, MAX_PREVIEW_LIMIT);
    }

    private boolean isRunnerPreviewQueryLike(String statement) {
        String type = FlinkSqlStatementInspector.statementType(statement);
        return "SELECT".equals(type)
                || "WITH".equals(type)
                || "VALUES".equals(type)
                || "TABLE".equals(type);
    }

    private boolean isGatewayPreviewQueryLike(String statement) {
        String type = FlinkSqlStatementInspector.statementType(statement);
        return "SHOW".equals(type)
                || "DESC".equals(type)
                || "DESCRIBE".equals(type)
                || "EXPLAIN".equals(type);
    }

    private String normalizePreviewJobName(String jobName) {
        String normalized = jobName == null || jobName.isBlank() ? "rayflow-insert-preview" : jobName.trim();
        return normalized + "-preview";
    }

    private record RunnerJarCacheKey(String clusterAddress, String absolutePath, long lastModified, long length) {
        private static RunnerJarCacheKey from(String clusterAddress, File runnerJar) {
            return new RunnerJarCacheKey(
                    clusterAddress == null ? "" : clusterAddress.trim(),
                    runnerJar.getAbsolutePath(),
                    runnerJar.lastModified(),
                    runnerJar.length()
            );
        }
    }

    private record ActivePreview(Long tenantId, Long clusterId, String previewId) {}

}
