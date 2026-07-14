package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.config.properties.RayflowPreviewProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.request.flink.FlinkSqlPreviewRequest;
import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import com.rayflow.server.service.submit.SqlRunnerJarResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkSqlPreviewService {

    private static final int DEFAULT_PREVIEW_LIMIT = 50;
    private static final int MAX_PREVIEW_LIMIT = 200;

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

    public FlinkSqlPreviewResponse executePreview(FlinkSqlPreviewRequest request) {
        flinkClusterService.getRequired(request.getClusterId());
        FlinkCluster cluster = resolvePreviewCluster();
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
                "查询预览当前仅支持 SELECT / WITH / VALUES / TABLE / SHOW / DESC / DESCRIBE / EXPLAIN，或单条 INSERT INTO ... SELECT ...。当前最后一条语句为: " + extractStatementType(lastStmt)
        );
    }

    private FlinkCluster resolvePreviewCluster() {
        try {
            return flinkClusterService.getRequiredGlobalByName(BuiltinResourceNames.FLINK_RUNTIME);
        } catch (BusinessException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未找到查询预览专用运行时: " + BuiltinResourceNames.FLINK_RUNTIME);
        }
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
        String jarId = null;
        try {
            File runnerJar = sqlRunnerJarResolver.resolve();
            jarId = restClient.uploadJar(runnerJar);
            jobId = runJarWithArgs(restClient, jarId, request, previewId, targetLimit, dependencies);

            return waitPreviewResult(previewId, jobId, restClient);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "查询预览提交失败: " + FlinkErrorParser.parse(e), e);
        } finally {
            deleteUploadedJarQuietly(restClient, jarId);
        }
    }

    private void deleteUploadedJarQuietly(FlinkRestClient restClient, String jarId) {
        if (jarId == null || jarId.isBlank()) {
            return;
        }
        try {
            restClient.deleteJar(jarId);
        } catch (Exception exception) {
            log.warn("Failed to delete preview runner JAR from Flink JobManager: jarId={}, error={}",
                    jarId, FlinkErrorParser.parse(exception));
        }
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
                "com.rayflow.flink.sqlrunner.RayFlowSqlRunner",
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
            sleepQuietly(500);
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
        String type = extractStatementType(statement);
        return "SELECT".equals(type)
                || "WITH".equals(type)
                || "VALUES".equals(type)
                || "TABLE".equals(type);
    }

    private boolean isGatewayPreviewQueryLike(String statement) {
        String type = extractStatementType(statement);
        return "SHOW".equals(type)
                || "DESC".equals(type)
                || "DESCRIBE".equals(type)
                || "EXPLAIN".equals(type);
    }

    private String extractStatementType(String statement) {
        String normalized = statement == null ? "" : statement.trim();
        if (normalized.isEmpty()) {
            return "EMPTY";
        }
        int end = normalized.length();
        for (int i = 0; i < normalized.length(); i++) {
            if (Character.isWhitespace(normalized.charAt(i))) {
                end = i;
                break;
            }
        }
        return normalized.substring(0, Math.max(end, 1)).toUpperCase();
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

    private void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

}
