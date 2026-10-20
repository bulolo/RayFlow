package com.rayflow.server.service.submit;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.service.JobDependencyValidator;
import com.rayflow.server.support.ThreadSleeper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Slf4j
@Component
@RequiredArgsConstructor
public class SqlGatewayFlinkJobSubmitter implements FlinkJobSubmitter {

    private static final String PAIMON_REMOVE_ORPHAN_JOB_NAME = "OrphanFilesClean";
    private static final long MAINTENANCE_TRACKING_WAIT_MS = 10000L;
    private static final long DML_TRACKING_WAIT_MS = 1L;
    private static final long OPERATION_POLL_INTERVAL_MS = 300L;

    private final JobDependencyValidator dependencyValidator;
    private final RayflowFlinkProperties flinkProperties;
    private final ObjectMapper objectMapper;

    @Override
    public FlinkJobSubmissionResult submit(Job job, FlinkCluster cluster) {
        if (cluster.getGatewayAddress() == null || cluster.getGatewayAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该运行时未配置 SQL Gateway 地址，无法使用 SQL_GATEWAY 提交方式");
        }
        if (!"SQL".equalsIgnoreCase(job.getJobType())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL Gateway 提交方式仅支持 SQL 类型的作业");
        }
        if (job.getContent() == null || job.getContent().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 作业内容不能为空");
        }
        FlinkSqlStatementInspector.SqlAnalysis sqlAnalysis = FlinkSqlStatementInspector.analyze(job.getContent());
        if (savepointSetStatement(job.getSavepointPath()) != null && !sqlAnalysis.hasInsert()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "SQL Gateway 指定 Savepoint 恢复仅支持 INSERT 作业，不支持维护或查询语句");
        }
        if (sqlAnalysis.selectOnly()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "SQL Gateway 正式作业不能只包含 SELECT：流式 SELECT 的生命周期绑定查询 Session，提交结束后会被取消。"
                            + "请使用 SQL 预览查看查询结果；长期运行的流作业请改为 INSERT INTO ... SELECT ...");
        }

        FlinkSqlGatewayClient client = gatewayClient(cluster);
        String sessionHandle = client.openSession("rayflow-submit-session-" + job.getId());
        try {
            executeDependencyJars(client, sessionHandle, job, cluster);
            executeFlinkConfigSets(client, sessionHandle, job, cluster);
            executePipelineNameSet(client, sessionHandle, job.getJobName());
            executeParallelismSet(client, sessionHandle, job.getParallelism());
            List<String> ddlOrSetStatements = new ArrayList<>();
            List<String> insertStatements = new ArrayList<>();

            for (String cleanStmt : sqlAnalysis.statements()) {
                if ("INSERT".equals(FlinkSqlStatementInspector.statementType(cleanStmt))) {
                    insertStatements.add(cleanStmt);
                } else {
                    ddlOrSetStatements.add(cleanStmt);
                }
            }

            // 1. 依次同步执行 DDL / SET / CALL 等前置或维护语句
            String lastOperationHandle = null;
            String lastMaintenanceStatement = null;
            long lastMaintenanceStartedAt = 0L;
            boolean maintenanceOnly = insertStatements.isEmpty();
            for (String ddlStmt : ddlOrSetStatements) {
                String statementType = FlinkSqlStatementInspector.statementType(ddlStmt);
                log.info("SQL Gateway Submitter: executing pre-statement, jobId={}, type={}", job.getId(), statementType);
                boolean maintenanceCall = maintenanceOnly && "CALL".equalsIgnoreCase(statementType);
                if (maintenanceCall) {
                    lastMaintenanceStatement = ddlStmt;
                    lastMaintenanceStartedAt = System.currentTimeMillis() - 1000;
                }
                String opHandle = client.executeStatement(sessionHandle, ddlStmt);
                if (maintenanceCall) {
                    String flinkJobId = waitMaintenanceFlinkJobId(cluster, ddlStmt, lastMaintenanceStartedAt);
                    if (flinkJobId != null) {
                        log.info("SQL Gateway Submitter: maintenance SQL submitted Flink job, jobId={}, flinkJobId={}", job.getId(), flinkJobId);
                        return FlinkJobSubmissionResult.running(flinkJobId);
                    }
                }
                try {
                    waitOperationFinished(client, sessionHandle, opHandle, preStatementWaitTimeoutMs(statementType));
                } catch (BusinessException e) {
                    String flinkJobId = maintenanceCall
                            ? findMaintenanceFlinkJobId(cluster, ddlStmt, lastMaintenanceStartedAt)
                            : null;
                    if (flinkJobId != null) {
                        log.info("SQL Gateway Submitter: maintenance SQL is still running in Flink after SQL Gateway wait timeout, jobId={}, flinkJobId={}", job.getId(), flinkJobId);
                        return FlinkJobSubmissionResult.running(flinkJobId);
                    }
                    throw e;
                }
                lastOperationHandle = opHandle;
            }

            // 2. 构造并执行 DML (INSERT) 语句
            if (insertStatements.isEmpty()) {
                String maintenanceFlinkJobId = findMaintenanceFlinkJobId(client, sessionHandle, lastOperationHandle);
                if (maintenanceFlinkJobId == null) {
                    maintenanceFlinkJobId = findMaintenanceFlinkJobId(cluster, lastMaintenanceStatement, lastMaintenanceStartedAt);
                }
                if (maintenanceFlinkJobId != null) {
                    log.info("SQL Gateway Submitter: maintenance SQL finished, jobId={}, operationHandle={}, flinkJobId={}", job.getId(), lastOperationHandle, maintenanceFlinkJobId);
                    return FlinkJobSubmissionResult.finished(lastOperationHandle, maintenanceFlinkJobId);
                }
                log.info("SQL Gateway Submitter: maintenance SQL finished, jobId={}, operationHandle={}", job.getId(), lastOperationHandle);
                return FlinkJobSubmissionResult.finished(lastOperationHandle);
            }

            String dmlSql;
            if (insertStatements.size() == 1) {
                dmlSql = insertStatements.get(0);
            } else {
                // 如果是多个 INSERT，合并为 STATEMENT SET 提交以合并运行图
                StringBuilder sb = new StringBuilder();
                sb.append("EXECUTE STATEMENT SET BEGIN\n");
                for (String insert : insertStatements) {
                    sb.append(insert).append(";\n");
                }
                sb.append("END;");
                dmlSql = sb.toString();
            }

            // Apply last so SQL SET statements cannot override the explicitly selected snapshot.
            String restoreStatement = savepointSetStatement(job.getSavepointPath());
            if (restoreStatement != null) {
                String restoreOp = client.executeStatement(sessionHandle, restoreStatement);
                waitOperationFinished(client, sessionHandle, restoreOp, sqlGatewayProperties().ddlWaitTimeoutMs());
            }
            log.info("SQL Gateway Submitter: submitting DML statement, jobId={}, insertCount={}", job.getId(), insertStatements.size());
            long dmlStartedAt = System.currentTimeMillis() - 1000L;
            String dmlOpHandle = client.executeStatement(sessionHandle, dmlSql);
            
            // 3. 轮询等待 DML 作业运行并获取生成的 Flink Job ID
            String flinkJobId = waitForDmlFlinkJobId(client, sessionHandle, dmlOpHandle, cluster,
                    job.getJobName(), dmlStartedAt, sqlGatewayProperties().dmlWaitTimeoutMs());
            log.info("SQL Gateway Submitter: job submitted successfully, flinkJobId={}", flinkJobId);
            return FlinkJobSubmissionResult.running(flinkJobId);

        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed to submit job via Flink SQL Gateway: {}", e.getMessage());
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Gateway 提交失败: " + FlinkErrorParser.parse(e), e);
        } finally {
            client.closeSession(sessionHandle);
        }
    }

    static String savepointSetStatement(String path) {
        return path == null || path.isBlank() ? null
                : "SET 'execution.state-recovery.path' = '" + escapeSqlLiteral(path.trim()) + "'";
    }

    FlinkSqlGatewayClient gatewayClient(FlinkCluster cluster) {
        return new FlinkSqlGatewayClient(cluster.getGatewayAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs());
    }

    FlinkRestClient restClient(FlinkCluster cluster) {
        return new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs());
    }

    private String findSubmittedFlinkJobId(FlinkCluster cluster, String jobName, long notBeforeEpochMillis) {
        if (cluster.getAddress() == null || cluster.getAddress().isBlank() || jobName == null || jobName.isBlank()) return null;
        try {
            return restClient(cluster).findLatestJobIdByName(jobName, notBeforeEpochMillis, DML_TRACKING_WAIT_MS);
        } catch (Exception e) {
            log.warn("SQL Gateway Submitter: failed to recover DML Flink job by name={}, reason={}", jobName, e.getMessage());
            return null;
        }
    }

    private String waitForDmlFlinkJobId(FlinkSqlGatewayClient client, String sessionHandle, String operationHandle,
                                        FlinkCluster cluster, String jobName, long notBeforeEpochMillis, long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        Object payload = null;
        String status = "RUNNING";
        while (System.currentTimeMillis() < deadline) {
            FlinkSqlGatewayClient.OperationStatusDetail detail = client.getOperationStatusDetail(sessionHandle, operationHandle);
            status = detail.status();
            payload = detail.payload();
            if ("FINISHED".equalsIgnoreCase(status)) return client.getExecutionJobId(sessionHandle, operationHandle);
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status) || "TIMEOUT".equalsIgnoreCase(status)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "Flink SQL Gateway 语句执行失败，状态为: " + status + "，详情: " + operationFailureDetail(client, sessionHandle, operationHandle, payload));
            }
            String recoveredJobId = isSessionRuntime(cluster)
                    ? findSubmittedFlinkJobId(cluster, jobName, notBeforeEpochMillis) : null;
            if (recoveredJobId != null) {
                log.info("SQL Gateway Submitter: DML operation still running; recovered Flink job, flinkJobId={}", recoveredJobId);
                return recoveredJobId;
            }
            ThreadSleeper.sleepOrThrow(OPERATION_POLL_INTERVAL_MS, "任务提交流程被中断");
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                "等待 Flink SQL Gateway 执行超时，当前状态为: " + status + "，详情: " + payload);
    }

    private boolean isSessionRuntime(FlinkCluster cluster) {
        return cluster != null && "session".equalsIgnoreCase(cluster.getDeploymentMode());
    }

    private void executeDependencyJars(
            FlinkSqlGatewayClient client, String sessionHandle, Job job, FlinkCluster cluster) {
        List<FlinkJarResource> resources = dependencyValidator.validateStandaloneJobResources(job, cluster);
        for (FlinkJarResource resource : resources) {
            String jarUri = resource.getStorageUri();
            String statement = "ADD JAR '" + escapeSqlLiteral(jarUri) + "'";
            String opHandle = client.executeStatement(sessionHandle, statement);
            waitOperationFinished(client, sessionHandle, opHandle, sqlGatewayProperties().ddlWaitTimeoutMs());
            log.info("SQL Gateway Submitter: dependency jar added to session, jobId={}, uri={}", job.getId(), jarUri);
        }
    }

    private String findMaintenanceFlinkJobId(FlinkSqlGatewayClient client, String sessionHandle, String operationHandle) {
        if (operationHandle == null || operationHandle.isBlank()) {
            return null;
        }
        return client.tryGetExecutionJobId(sessionHandle, operationHandle).orElse(null);
    }

    private String waitMaintenanceFlinkJobId(FlinkCluster cluster, String statement, long notBeforeEpochMillis) {
        String jobName = maintenanceFlinkJobName(statement);
        if (jobName == null) {
            return null;
        }
        try {
            FlinkRestClient restClient = new FlinkRestClient(
                    cluster.getAddress(),
                    flinkProperties.restConnectTimeoutMs(),
                    flinkProperties.restReadTimeoutMs());
            return restClient.findLatestJobIdByName(jobName, notBeforeEpochMillis, MAINTENANCE_TRACKING_WAIT_MS);
        } catch (Exception e) {
            log.warn("SQL Gateway Submitter: failed to locate maintenance Flink job by name={}, reason={}", jobName, e.getMessage());
            return null;
        }
    }

    private String findMaintenanceFlinkJobId(FlinkCluster cluster, String statement, long notBeforeEpochMillis) {
        String jobName = maintenanceFlinkJobName(statement);
        if (jobName == null || notBeforeEpochMillis <= 0) {
            return null;
        }
        try {
            FlinkRestClient restClient = new FlinkRestClient(
                    cluster.getAddress(),
                    flinkProperties.restConnectTimeoutMs(),
                    flinkProperties.restReadTimeoutMs());
            return restClient.findLatestJobIdByName(jobName, notBeforeEpochMillis, 1L);
        } catch (Exception e) {
            log.warn("SQL Gateway Submitter: failed to locate finished maintenance Flink job by name={}, reason={}", jobName, e.getMessage());
            return null;
        }
    }

    private String maintenanceFlinkJobName(String statement) {
        if (statement != null && statement.toLowerCase().contains("remove_orphan_files")) {
            return PAIMON_REMOVE_ORPHAN_JOB_NAME;
        }
        return null;
    }

    private void waitOperationFinished(FlinkSqlGatewayClient client, String sessionHandle, String opHandle, long timeoutMs) {
        long start = System.currentTimeMillis();
        String status = "RUNNING";
        Object payload = null;
        while (System.currentTimeMillis() - start < timeoutMs) {
            FlinkSqlGatewayClient.OperationStatusDetail detail = client.getOperationStatusDetail(sessionHandle, opHandle);
            status = detail.status();
            payload = detail.payload();
            if ("FINISHED".equalsIgnoreCase(status)) {
                return;
            }
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status) || "TIMEOUT".equalsIgnoreCase(status)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "Flink SQL Gateway 语句执行失败，状态为: " + status + "，详情: " + operationFailureDetail(client, sessionHandle, opHandle, payload));
            }
            ThreadSleeper.sleepOrThrow(OPERATION_POLL_INTERVAL_MS, "任务提交流程被中断");
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待 Flink SQL Gateway 执行超时，当前状态为: " + status + "，详情: " + payload);
    }

    private Object operationFailureDetail(FlinkSqlGatewayClient client, String sessionHandle, String opHandle, Object statusPayload) {
        try {
            Map<String, Object> result = client.getExecutionResult(sessionHandle, opHandle, "0");
            if (result != null && !result.isEmpty()) {
                return result;
            }
        } catch (Exception e) {
            return statusPayload + "，结果详情读取失败: " + FlinkErrorParser.parse(e);
        }
        return statusPayload;
    }

    private void executePipelineNameSet(FlinkSqlGatewayClient client, String sessionHandle, String jobName) {
        String normalizedJobName = jobName == null || jobName.isBlank() ? "rayflow-flink-job" : jobName.trim();
        String statement = "SET 'pipeline.name' = '" + escapeSqlLiteral(normalizedJobName) + "'";
        String opHandle = client.executeStatement(sessionHandle, statement);
        waitOperationFinished(client, sessionHandle, opHandle, sqlGatewayProperties().ddlWaitTimeoutMs());
    }

    private void executeFlinkConfigSets(
            FlinkSqlGatewayClient client,
            String sessionHandle,
            Job job,
            FlinkCluster cluster) {
        for (String statement : flinkConfigSetStatements(job, cluster, objectMapper)) {
            String opHandle = client.executeStatement(sessionHandle, statement);
            waitOperationFinished(client, sessionHandle, opHandle, sqlGatewayProperties().ddlWaitTimeoutMs());
        }
    }

    static List<String> flinkConfigSetStatements(String flinkConfig, ObjectMapper objectMapper) {
        return flinkConfigSetStatements(parseFlinkConfig(flinkConfig, objectMapper));
    }

    static List<String> flinkConfigSetStatements(Job job, FlinkCluster cluster, ObjectMapper objectMapper) {
        Map<String, Object> jobConfig = parseFlinkConfig(job == null ? null : job.getFlinkConfig(), objectMapper);
        FlinkJobStoragePolicy.appendK8sSessionStorageDirectories(jobConfig, job, cluster);
        return flinkConfigSetStatements(jobConfig);
    }

    private static Map<String, Object> parseFlinkConfig(String flinkConfig, ObjectMapper objectMapper) {
        if (flinkConfig == null || flinkConfig.isBlank() || "{}".equals(flinkConfig.trim())) {
            return new LinkedHashMap<>();
        }
        try {
            Map<String, Object> config = objectMapper.readValue(
                    flinkConfig, new TypeReference<LinkedHashMap<String, Object>>() {});
            config.values().removeIf(value -> value == null);
            return config;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 配置必须是 JSON 对象: " + e.getMessage());
        }
    }

    private static List<String> flinkConfigSetStatements(Map<String, Object> config) {
        List<String> statements = new ArrayList<>();
        config.forEach((key, value) -> {
            if (key != null && !key.isBlank() && value != null) {
                statements.add("SET '" + escapeSqlLiteral(key) + "' = '"
                        + escapeSqlLiteral(String.valueOf(value)) + "'");
            }
        });
        return statements;
    }

    private void executeParallelismSet(FlinkSqlGatewayClient client, String sessionHandle, Integer parallelism) {
        String opHandle = client.executeStatement(sessionHandle, parallelismSetStatement(parallelism));
        waitOperationFinished(client, sessionHandle, opHandle, sqlGatewayProperties().ddlWaitTimeoutMs());
    }

    static String parallelismSetStatement(Integer parallelism) {
        int normalizedParallelism = parallelism == null || parallelism < 1 ? 1 : parallelism;
        return "SET 'parallelism.default' = '" + normalizedParallelism + "'";
    }

    private long preStatementWaitTimeoutMs(String statementType) {
        if ("CALL".equalsIgnoreCase(statementType)) {
            return sqlGatewayProperties().maintenanceWaitTimeoutMs();
        }
        return sqlGatewayProperties().ddlWaitTimeoutMs();
    }

    private RayflowFlinkProperties.SqlGateway sqlGatewayProperties() {
        return flinkProperties.sqlGateway();
    }

    private static String escapeSqlLiteral(String value) {
        return value.replace("'", "''");
    }

}
