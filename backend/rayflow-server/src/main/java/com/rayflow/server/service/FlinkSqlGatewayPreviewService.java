package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.config.properties.RayflowPreviewProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import com.rayflow.server.support.ThreadSleeper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class FlinkSqlGatewayPreviewService {

    private final RayflowFlinkProperties flinkProperties;
    private final RayflowPreviewProperties previewProperties;
    private final FlinkSqlGatewayResultParser resultParser;

    public FlinkSqlPreviewResponse execute(
            FlinkCluster cluster,
            FlinkSqlStatementInspector.SqlAnalysis analysis,
            int targetLimit,
            List<FlinkJarResource> dependencies
    ) {
        if (cluster.getGatewayAddress() == null || cluster.getGatewayAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该运行时未配置 SQL Gateway，当前语句无法进行查询预览");
        }

        FlinkSqlGatewayClient client = new FlinkSqlGatewayClient(
                cluster.getGatewayAddress(),
                flinkProperties.restConnectTimeoutMs(),
                flinkProperties.restReadTimeoutMs());
        if (!client.isHealthy()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink SQL Gateway 连接失败，请检查网关地址或状态: " + cluster.getGatewayAddress());
        }

        String sessionHandle = client.openSession("rayflow-preview-session-" + System.currentTimeMillis());
        String previewOpHandle = null;
        try {
            for (FlinkJarResource dependency : dependencies) {
                String addJarHandle = client.executeStatement(
                        sessionHandle,
                        "ADD JAR '" + escapeSqlLiteral(dependency.getStorageUri()) + "'");
                waitOperationFinished(client, sessionHandle, addJarHandle, previewProperties.waitTimeoutMs());
            }
            List<String> statements = analysis.statements();
            for (int i = 0; i < statements.size(); i++) {
                boolean resultStatement = i == statements.size() - 1;
                String statement = statements.get(i);
                previewOpHandle = client.executeStatement(sessionHandle, statement);
                waitOperationFinished(client, sessionHandle, previewOpHandle, previewProperties.waitTimeoutMs());
                if (!resultStatement) {
                    previewOpHandle = null;
                }
            }

            if (previewOpHandle == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "查询预览未找到可执行的结果语句");
            }
            return collectPreviewResult(client, sessionHandle, previewOpHandle, targetLimit);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "查询预览提交失败: " + FlinkErrorParser.parse(e));
        } finally {
            if (previewOpHandle != null) {
                client.cancelOperation(sessionHandle, previewOpHandle);
            }
            client.closeSession(sessionHandle);
        }
    }

    private void waitOperationFinished(
            FlinkSqlGatewayClient client,
            String sessionHandle,
            String operationHandle,
            long timeoutMs
    ) {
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
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "查询预览执行失败，当前状态为: " + status);
            }
            ThreadSleeper.sleepQuietly(500);
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待查询预览结果超时，当前状态为: " + status);
    }

    @SuppressWarnings("unchecked")
    private FlinkSqlPreviewResponse collectPreviewResult(
            FlinkSqlGatewayClient client,
            String sessionHandle,
            String operationHandle,
            int targetLimit
    ) {
        List<FlinkSqlGatewayResultParser.QueryColumn> columns = new ArrayList<>();
        List<Map<String, Object>> rows = new ArrayList<>();
        boolean truncated = false;
        String token = "0";
        long deadline = System.currentTimeMillis() + previewProperties.waitTimeoutMs();

        while (token != null && !token.isBlank()) {
            Map<String, Object> page = client.getExecutionResult(sessionHandle, operationHandle, token);
            if (isResultNotReady(page)) {
                if (System.currentTimeMillis() >= deadline) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待查询预览数据超时");
                }
                ThreadSleeper.sleepQuietly(500);
                continue;
            }
            if (columns.isEmpty()) {
                columns.addAll(resultParser.parseColumns(page));
            }

            Map<String, Object> results = page == null ? null : (Map<String, Object>) page.get("results");
            List<?> data = results == null ? null : (List<?>) results.get("data");
            if (data != null) {
                for (Object item : data) {
                    if (rows.size() >= targetLimit) {
                        truncated = true;
                        break;
                    }
                    rows.add(resultParser.parseRow(item, columns));
                }
            }
            if (truncated) {
                break;
            }

            token = resultParser.extractNextResultToken(page);
            if (token == null || token.isBlank()) {
                break;
            }
        }
        FlinkSqlPreviewResponse response = new FlinkSqlPreviewResponse();
        response.setPreviewType("TABLE");
        response.setColumns(columns.stream()
                .map(column -> new FlinkSqlPreviewResponse.ColumnInfo(column.name(), column.type()))
                .toList());
        response.setData(rows);
        response.setTruncated(truncated);
        response.setMessage("查询预览结果");
        return response;
    }

    static boolean isResultNotReady(Map<String, Object> page) {
        return page != null && "NOT_READY".equalsIgnoreCase(String.valueOf(page.get("resultType")));
    }

    private static String escapeSqlLiteral(String value) {
        return value.replace("'", "''");
    }
}
