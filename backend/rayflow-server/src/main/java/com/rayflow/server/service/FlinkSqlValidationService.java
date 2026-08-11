package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.config.properties.RayflowPreviewProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.request.flink.FlinkSqlValidateRequest;
import com.rayflow.server.model.response.flink.FlinkSqlValidateResponse;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import com.rayflow.server.support.ThreadSleeper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class FlinkSqlValidationService {

    private static final String MISSING_GATEWAY_ERROR = "当前运行时未配置 SQL Gateway 地址，无法执行 SQL 检查";
    private static final String MISSING_BUILTIN_RUNTIME_ERROR = "当前 K8s Application 运行时未配置 SQL Gateway，且未找到内置 Flink 运行时，无法执行基础 SQL 检查";
    private static final String MISSING_BUILTIN_GATEWAY_ERROR = "当前 K8s Application 运行时未配置 SQL Gateway，且内置 Flink 运行时未配置 SQL Gateway，无法执行基础 SQL 检查";
    private static final String K8S_APPLICATION_FALLBACK_NOTICE = "当前作业运行时为 K8s Application，已使用内置 Flink SQL Gateway 做基础执行计划检查；结果不代表 K8s 作业镜像依赖、网络和运行配置完全一致。";

    private final FlinkClusterService flinkClusterService;
    private final VariableService variableService;
    private final RayflowFlinkProperties flinkProperties;
    private final RayflowPreviewProperties previewProperties;

    public void ensurePreviewSqlValid(FlinkCluster cluster, List<String> statements) {
        FlinkSqlValidateResponse validation = validateWithGateway(cluster, statements);
        if (Boolean.TRUE.equals(validation.getValid())) {
            return;
        }
        String message = validation.getMessage();
        if (validation.getResults() != null) {
            for (FlinkSqlValidateResponse.StatementResult result : validation.getResults()) {
                if (!Boolean.TRUE.equals(result.getParseTrue()) || !Boolean.TRUE.equals(result.getExplainTrue())) {
                    message = result.getError() == null || result.getError().isBlank() ? message : result.getError();
                    break;
                }
            }
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "查询预览检查失败: " + (message == null ? "SQL 未通过检查" : message));
    }

    public FlinkSqlValidateResponse validate(FlinkSqlValidateRequest request) {
        FlinkCluster cluster = flinkClusterService.getRequired(request.getClusterId());
        ValidationRuntime validationRuntime = resolveValidationRuntime(cluster);
        if (validationRuntime.error() != null) {
            return invalid(validationRuntime.error(), 1, 1, 0);
        }
        try {
            String renderedSql = variableService.renderSqlForCurrentTenant(request.getSql());
            FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(renderedSql);
            if (analysis.statements().isEmpty()) {
                return invalid("SQL 内容不能为空", 1, 1, 0);
            }
            FlinkSqlValidateResponse response = validateWithGateway(validationRuntime.cluster(), analysis.statements());
            return appendRuntimeNotice(response, validationRuntime.notice());
        } catch (BusinessException e) {
            return invalid(withRuntimeNotice("SQL 检查失败: " + e.getMessage(), validationRuntime.notice()), 1, 1, 0);
        } catch (Exception e) {
            return invalid(withRuntimeNotice("SQL 检查失败: " + FlinkErrorParser.parse(e), validationRuntime.notice()), 1, 1, 0);
        }
    }

    private ValidationRuntime resolveValidationRuntime(FlinkCluster requestedCluster) {
        if (hasGateway(requestedCluster)) {
            return ValidationRuntime.ready(requestedCluster);
        }
        if (!FlinkK8sMode.isApplication(requestedCluster)) {
            return ValidationRuntime.error(MISSING_GATEWAY_ERROR);
        }
        FlinkCluster builtinRuntime;
        try {
            builtinRuntime = flinkClusterService.getRequiredGlobalByName(BuiltinResourceNames.FLINK_RUNTIME);
        } catch (BusinessException e) {
            return ValidationRuntime.error(MISSING_BUILTIN_RUNTIME_ERROR);
        }
        if (!hasGateway(builtinRuntime)) {
            return ValidationRuntime.error(MISSING_BUILTIN_GATEWAY_ERROR);
        }
        return ValidationRuntime.readyWithNotice(builtinRuntime, K8S_APPLICATION_FALLBACK_NOTICE);
    }

    private boolean hasGateway(FlinkCluster cluster) {
        return cluster != null && cluster.getGatewayAddress() != null && !cluster.getGatewayAddress().isBlank();
    }

    private FlinkSqlValidateResponse appendRuntimeNotice(FlinkSqlValidateResponse response, String notice) {
        if (notice == null || notice.isBlank()) {
            return response;
        }
        response.setMessage(withRuntimeNotice(response.getMessage(), notice));
        return response;
    }

    private String withRuntimeNotice(String message, String notice) {
        if (notice == null || notice.isBlank()) {
            return message;
        }
        if (message == null || message.isBlank()) {
            return notice;
        }
        return message + "。" + notice;
    }

    private FlinkSqlValidateResponse invalid(String message, int line, int column, int statementCount) {
        return FlinkSqlValidateResponse.builder()
                .valid(false)
                .message(message)
                .line(Math.max(line, 1))
                .column(Math.max(column, 1))
                .statementCount(statementCount)
                .results(List.of())
                .build();
    }

    private FlinkSqlValidateResponse validateWithGateway(FlinkCluster cluster, List<String> statements) {
        FlinkSqlGatewayClient client = new FlinkSqlGatewayClient(
                cluster.getGatewayAddress(),
                flinkProperties.restConnectTimeoutMs(),
                flinkProperties.restReadTimeoutMs());
        String sessionHandle = client.openSession("rayflow-check-session-" + System.currentTimeMillis());
        List<FlinkSqlValidateResponse.StatementResult> results = new ArrayList<>();
        List<IndexedStatement> insertStatements = new ArrayList<>();
        try {
            for (int i = 0; i < statements.size(); i++) {
                String statement = statements.get(i);
                String type = FlinkSqlStatementInspector.statementType(statement);
                if ("INSERT".equals(type)) {
                    insertStatements.add(new IndexedStatement(i + 1, statement));
                    continue;
                }
                if (shouldSkipExecutionValidation(type)) {
                    results.add(skippedExecutionValidationResult(i + 1, type, statement));
                    continue;
                }
                FlinkSqlValidateResponse.StatementResult result = validateGatewayStatement(client, sessionHandle, i + 1, statement);
                results.add(result);
                if (!Boolean.TRUE.equals(result.getParseTrue()) || !Boolean.TRUE.equals(result.getExplainTrue())) {
                    return buildValidateResponse(false, "SQL 检查失败: 第 " + (i + 1) + " 条语句未通过", statements.size(), results);
                }
            }
            if (!insertStatements.isEmpty()) {
                FlinkSqlValidateResponse.StatementResult result = validateInsertStatements(client, sessionHandle, insertStatements);
                results.add(result);
                if (!Boolean.TRUE.equals(result.getParseTrue()) || !Boolean.TRUE.equals(result.getExplainTrue())) {
                    return buildValidateResponse(false, "SQL 检查失败: 第 " + result.getIndex() + " 条语句未通过", statements.size(), results);
                }
            }
            return buildValidateResponse(true, "SQL 检查通过，共 " + statements.size() + " 条语句", statements.size(), results);
        } finally {
            client.closeSession(sessionHandle);
        }
    }

    private FlinkSqlValidateResponse buildValidateResponse(
            boolean valid,
            String message,
            int statementCount,
            List<FlinkSqlValidateResponse.StatementResult> results) {
        return FlinkSqlValidateResponse.builder()
                .valid(valid)
                .message(message)
                .line(valid ? null : 1)
                .column(valid ? null : 1)
                .statementCount(statementCount)
                .results(results)
                .build();
    }

    private FlinkSqlValidateResponse.StatementResult validateGatewayStatement(
            FlinkSqlGatewayClient client,
            String sessionHandle,
            int index,
            String statement) {
        long start = System.currentTimeMillis();
        String type = FlinkSqlStatementInspector.statementType(statement);
        String checkStatement = buildGatewayCheckStatement(statement, type);
        try {
            String operationHandle = client.executeStatement(sessionHandle, checkStatement);
            waitGatewayOperationFinished(client, sessionHandle, operationHandle, previewProperties.waitTimeoutMs());
            String explain = shouldExplain(type) ? collectGatewayExplainText(client, sessionHandle, operationHandle) : null;
            return FlinkSqlValidateResponse.StatementResult.builder()
                    .index(index)
                    .type(type)
                    .sql(statement)
                    .explain(explain)
                    .error(null)
                    .parseTrue(true)
                    .explainTrue(true)
                    .explainTimeMs(System.currentTimeMillis() - start)
                    .build();
        } catch (Exception e) {
            String error = FlinkErrorParser.parse(e);
            return FlinkSqlValidateResponse.StatementResult.builder()
                    .index(index)
                    .type(type)
                    .sql(statement)
                    .explain(null)
                    .error(error)
                    .parseTrue(!looksLikeSqlParseError(error))
                    .explainTrue(false)
                    .explainTimeMs(System.currentTimeMillis() - start)
                    .build();
        }
    }

    private FlinkSqlValidateResponse.StatementResult validateInsertStatements(
            FlinkSqlGatewayClient client,
            String sessionHandle,
            List<IndexedStatement> insertStatements) {
        if (insertStatements.size() == 1) {
            IndexedStatement statement = insertStatements.get(0);
            return validateGatewayStatement(client, sessionHandle, statement.index(), statement.statement());
        }
        String statementSet = buildExplainStatementSet(insertStatements);
        long start = System.currentTimeMillis();
        try {
            String operationHandle = client.executeStatement(sessionHandle, statementSet);
            waitGatewayOperationFinished(client, sessionHandle, operationHandle, previewProperties.waitTimeoutMs());
            String explain = collectGatewayExplainText(client, sessionHandle, operationHandle);
            return FlinkSqlValidateResponse.StatementResult.builder()
                    .index(insertStatements.get(0).index())
                    .type("STATEMENT_SET")
                    .sql(joinIndexedSql(insertStatements))
                    .explain(explain)
                    .error(null)
                    .parseTrue(true)
                    .explainTrue(true)
                    .explainTimeMs(System.currentTimeMillis() - start)
                    .build();
        } catch (Exception e) {
            String error = FlinkErrorParser.parse(e);
            return FlinkSqlValidateResponse.StatementResult.builder()
                    .index(insertStatements.get(0).index())
                    .type("STATEMENT_SET")
                    .sql(joinIndexedSql(insertStatements))
                    .explain(null)
                    .error(error)
                    .parseTrue(!looksLikeSqlParseError(error))
                    .explainTrue(false)
                    .explainTimeMs(System.currentTimeMillis() - start)
                    .build();
        }
    }

    private String buildExplainStatementSet(List<IndexedStatement> insertStatements) {
        StringBuilder sb = new StringBuilder("EXPLAIN EXECUTE STATEMENT SET BEGIN\n");
        for (IndexedStatement insert : insertStatements) {
            sb.append(insert.statement()).append(";\n");
        }
        sb.append("END");
        return sb.toString();
    }

    private String joinIndexedSql(List<IndexedStatement> insertStatements) {
        StringBuilder sb = new StringBuilder();
        for (IndexedStatement insert : insertStatements) {
            if (!sb.isEmpty()) {
                sb.append("\n\n");
            }
            sb.append("-- #").append(insert.index()).append('\n').append(insert.statement());
        }
        return sb.toString();
    }

    private String buildGatewayCheckStatement(String statement, String type) {
        if ("EXPLAIN".equals(type) || !shouldExplain(type)) {
            return statement;
        }
        return "EXPLAIN " + statement;
    }

    private boolean shouldExplain(String type) {
        return "INSERT".equals(type)
                || "SELECT".equals(type)
                || "WITH".equals(type)
                || "VALUES".equals(type)
                || "TABLE".equals(type)
                || "EXECUTE".equals(type);
    }

    private boolean shouldSkipExecutionValidation(String type) {
        return "CALL".equals(type);
    }

    private FlinkSqlValidateResponse.StatementResult skippedExecutionValidationResult(int index, String type, String statement) {
        return FlinkSqlValidateResponse.StatementResult.builder()
                .index(index)
                .type(type)
                .sql(statement)
                .explain("该语句是 Flink procedure 调用，校验阶段不会执行，也不会生成执行计划。")
                .error(null)
                .parseTrue(true)
                .explainTrue(true)
                .explainTimeMs(0L)
                .build();
    }

    private boolean looksLikeSqlParseError(String error) {
        if (error == null || error.isBlank()) {
            return false;
        }
        String normalized = error.toLowerCase(Locale.ROOT);
        return normalized.contains("parse")
                || normalized.contains("parser")
                || normalized.contains("encountered")
                || normalized.contains("syntax")
                || normalized.contains("sql parse")
                || normalized.contains("from line");
    }

    @SuppressWarnings("unchecked")
    private String collectGatewayExplainText(FlinkSqlGatewayClient client, String sessionHandle, String operationHandle) {
        Map<String, Object> page = client.getExecutionResult(sessionHandle, operationHandle, "0");
        Map<String, Object> results = page == null ? null : (Map<String, Object>) page.get("results");
        List<?> data = results == null ? null : (List<?>) results.get("data");
        if (data == null || data.isEmpty()) {
            return null;
        }
        StringBuilder sb = new StringBuilder();
        for (Object rowObj : data) {
            if (!(rowObj instanceof Map<?, ?> row)) {
                continue;
            }
            Object fieldsObj = row.get("fields");
            if (!(fieldsObj instanceof List<?> fields)) {
                continue;
            }
            for (Object field : fields) {
                if (field != null) {
                    if (!sb.isEmpty()) {
                        sb.append('\n');
                    }
                    sb.append(field);
                }
            }
        }
        return sb.isEmpty() ? null : sb.toString();
    }

    private void waitGatewayOperationFinished(
            FlinkSqlGatewayClient client,
            String sessionHandle,
            String operationHandle,
            long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        String status = "PENDING";
        while (System.currentTimeMillis() < deadline) {
            status = client.getOperationStatus(sessionHandle, operationHandle);
            if ("FINISHED".equalsIgnoreCase(status)) {
                return;
            }
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status) || "TIMEOUT".equalsIgnoreCase(status) || "CLOSED".equalsIgnoreCase(status)) {
                try {
                    client.getExecutionResult(sessionHandle, operationHandle, "0");
                } catch (Exception e) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), FlinkErrorParser.parse(e));
                }
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 检查执行失败，当前状态为: " + status);
            }
            ThreadSleeper.sleepQuietly(500);
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待 SQL 检查结果超时，当前状态为: " + status);
    }

    private record IndexedStatement(int index, String statement) {
    }

    private record ValidationRuntime(FlinkCluster cluster, String notice, String error) {

        static ValidationRuntime ready(FlinkCluster cluster) {
            return new ValidationRuntime(cluster, null, null);
        }

        static ValidationRuntime readyWithNotice(FlinkCluster cluster, String notice) {
            return new ValidationRuntime(cluster, notice, null);
        }

        static ValidationRuntime error(String message) {
            return new ValidationRuntime(null, null, message);
        }
    }
}
