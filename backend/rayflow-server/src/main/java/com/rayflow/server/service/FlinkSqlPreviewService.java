package com.rayflow.server.service;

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
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import com.rayflow.server.service.submit.SqlRunnerJarResolver;
import com.rayflow.server.support.ThreadSleeper;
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

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkSqlPreviewService {

    private static final int DEFAULT_PREVIEW_LIMIT = 50;
    private static final int MAX_PREVIEW_LIMIT = 200;
    private static final String SQL_RUNNER_MAIN_CLASS = "com.rayflow.flink.sqlrunner.RayFlowSqlRunner";

    private final FlinkClusterService flinkClusterService;
    private final VariableService variableService;
    private final FlinkSqlValidationService flinkSqlValidationService;
    private final FlinkSqlGatewayPreviewService flinkSqlGatewayPreviewService;
    private final FlinkSqlPreviewResultStore previewResultStore;
    private final FlinkJobDependencyValidator dependencyValidator;
    private final TenantAccessService tenantAccessService;
    private final SqlRunnerJarResolver sqlRunnerJarResolver;
    private final PreviewCallbackTokenProvider previewCallbackTokenProvider;
    private final RayflowFlinkProperties flinkProperties;
    private final RayflowPreviewProperties previewProperties;
    private final ConcurrentHashMap<RunnerJarCacheKey, String> runnerJarIds = new ConcurrentHashMap<>();

    public FlinkSqlPreviewResponse executePreview(FlinkSqlPreviewRequest request) {
        FlinkCluster cluster = flinkClusterService.getRequired(request.getClusterId());
        request.setSql(variableService.renderSqlForCurrentTenant(request.getSql()));
        List<FlinkJarResource> dependencies = resolvePreviewDependencies(request, cluster);

        FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(request.getSql());
        if (analysis.statements().isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 内容不能为空");
        }

        int limit = normalizeLimit(request.getLimit());
        String lastStmt = analysis.statements().get(analysis.statements().size() - 1);
        if (analysis.hasInsert()) {
            flinkSqlValidationService.ensurePreviewSqlValid(cluster, analysis.statements());
            return executeRunnerPreview(cluster, request, analysis, limit, dependencies);
        }
        if (isRunnerPreviewQueryLike(lastStmt) || isGatewayPreviewQueryLike(lastStmt)) {
            return flinkSqlGatewayPreviewService.execute(cluster, analysis, limit, dependencies);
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

        String previewId = previewResultStore.createPendingSession();
        String jobId = null;
        try {
            File runnerJar = sqlRunnerJarResolver.resolve();
            RunnerJarCacheKey runnerJarKey = RunnerJarCacheKey.from(cluster.getAddress(), runnerJar);
            String jarId = getCachedRunnerJarId(restClient, runnerJarKey, runnerJar);
            try {
                jobId = runJarWithArgs(restClient, jarId, request, previewId, targetLimit, dependencies);
            } catch (Exception runError) {
                String refreshedJarId = refreshCachedRunnerJarId(restClient, runnerJarKey, runnerJar, jarId);
                jobId = runJarWithArgs(restClient, refreshedJarId, request, previewId, targetLimit, dependencies);
            }

            return waitPreviewResult(previewId, jobId, restClient);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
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
            String previewId,
            int targetLimit,
            List<FlinkJarResource> dependencies
    ) {
        String sqlBase64 = Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(request.getSql().getBytes(StandardCharsets.UTF_8));
        String jobNameBase64 = Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(normalizePreviewJobName(request.getJobName()).getBytes(StandardCharsets.UTF_8));

        String programArgs = "--sql-base64 " + sqlBase64
                + " --job-name-base64 " + jobNameBase64
                + " --parallelism " + 1
                + " --preview true"
                + " --preview-id " + previewId
                + " --preview-limit " + targetLimit
                + " --preview-callback-url " + buildCallbackUrl(previewId)
                + " --preview-callback-token " + previewCallbackTokenProvider.token();

        LinkedHashSet<String> pipelineJars = new LinkedHashSet<>();
        dependencies.stream().map(FlinkJarResource::getStorageUri).forEach(pipelineJars::add);
        Map<String, String> flinkConfiguration = pipelineJars.isEmpty()
                ? Map.of()
                : Map.of("pipeline.jars", String.join(";", pipelineJars));

        return restClient.runJar(
                jarId,
                SQL_RUNNER_MAIN_CLASS,
                programArgs,
                1,
                null,
                flinkConfiguration
        );
    }

    private List<FlinkJarResource> resolvePreviewDependencies(
            FlinkSqlPreviewRequest request, FlinkCluster cluster) {
        FlinkJob previewJob = new FlinkJob();
        previewJob.setJobType("SQL");
        previewJob.setJobName(request.getJobName());
        previewJob.setContent(request.getSql());
        previewJob.setDependencyRefs(request.getDependencyRefs());
        previewJob.setTenantId(tenantAccessService.requireCurrentTenantId());
        return dependencyValidator.validateStandaloneJobResources(previewJob, cluster);
    }

    private FlinkSqlPreviewResponse waitPreviewResult(String previewId, String jobId, FlinkRestClient restClient) {
        long deadline = System.currentTimeMillis() + previewProperties.waitTimeoutMs();
        while (System.currentTimeMillis() < deadline) {
            FlinkSqlPreviewResultStore.PreviewSession session = previewResultStore.get(previewId);
            if (session != null) {
                if (session.getStatus() == FlinkSqlPreviewResultStore.Status.SUCCESS) {
                    FlinkSqlPreviewResponse response = new FlinkSqlPreviewResponse();
                    response.setPreviewType(session.getPreviewType() == null ? "TABLE" : session.getPreviewType());
                    response.setColumns(session.getColumns());
                    response.setData(session.getData());
                    response.setTruncated(session.isTruncated());
                    response.setMessage("SINK_TABLE".equals(session.getPreviewType()) ? "INSERT 预览结果，不会写入真实目标" : "查询预览结果");
                    return response;
                }
                if (session.getStatus() == FlinkSqlPreviewResultStore.Status.FAILED) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), session.getErrorMessage());
                }
            }
            ThreadSleeper.sleepQuietly(500);
        }
        if (jobId != null && !jobId.isBlank()) {
            try {
                restClient.cancelJob(jobId);
            } catch (Exception e) {
                log.warn("Failed to cancel timed-out preview job {}: {}", jobId, e.getMessage());
            }
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待查询预览结果超时");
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

    private String buildCallbackUrl(String previewId) {
        String base = previewProperties.callbackBaseUrl();
        if (base == null || base.isBlank()) {
            base = "http://backend:3000";
        }
        while (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return base + "/internal/flink/sql-preview-results/" + previewId;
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

}
