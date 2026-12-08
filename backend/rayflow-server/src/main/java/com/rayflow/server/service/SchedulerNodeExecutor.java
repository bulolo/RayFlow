package com.rayflow.server.service;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.support.ThreadSleeper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Map;

import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RETRYING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_FINISHED;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_SUSPENDED;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_SHELL;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_DB_SQL;
import static com.rayflow.server.model.enums.SchedulerConstants.TIMEOUT_POLICY_KILL_AND_ALARM;

@Slf4j
@Service
@RequiredArgsConstructor
class SchedulerNodeExecutor {

    private final JobRuntimeService jobRuntimeService;
    private final JobService jobService;
    private final JobVersionService jobVersionService;
    private final JobStatusSyncService jobStatusSyncService;
    private final JobAlertService jobAlertService;
    private final SchedulerExecutionState executionState;
    private final SchedulerNodeExecutionMapper nodeExecutionMapper;
    private final SchedulerExecutionLogService executionLogService;
    private final RemoteShellExecutionService remoteShellExecutionService;
    private final SchedulerStarRocksSqlService schedulerStarRocksSqlService;
    private final VariableService variableService;

    void cancelNodeRuntimeJobQuietly(SchedulerNodeExecution nodeExecution) {
        cancelNodeRuntimeJobQuietly(nodeExecution, null);
    }

    void cancelNodeRuntimeJobQuietly(SchedulerNodeExecution nodeExecution, String reason) {
        if (NODE_TYPE_SHELL.equals(nodeExecution.getNodeType())) {
            remoteShellExecutionService.cancelExecution(
                    RemoteShellExecutionService.schedulerNodeExecutionKey(nodeExecution.getId()));
            return;
        }
        if (NODE_TYPE_DB_SQL.equals(JobTypeCompatibility.normalizeType(nodeExecution.getNodeType()))) {
            schedulerStarRocksSqlService.cancelExecution(starRocksNodeExecutionKey(nodeExecution.getId()));
            return;
        }
        try {
            jobRuntimeService.cancelJobForTenant(nodeExecution.getJobId(), nodeExecution.getTenantId(), reason);
        } catch (Exception e) {
            log.warn("Failed to cancel scheduler node runtime job: nodeExecutionId={}, error={}",
                    nodeExecution.getId(), e.getMessage());
        }
    }

    private void executeSingleNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        if (NODE_TYPE_SHELL.equals(node.getNodeType())) {
            executeSingleShellNode(execution, node, nodeExecution, workflowVariables);
            return;
        }
        if (NODE_TYPE_DB_SQL.equals(node.getNodeType())) {
            executeSingleStarRocksSqlNode(execution, node, nodeExecution, workflowVariables);
            return;
        }
        executeSingleFlinkNode(execution, node, nodeExecution, workflowVariables);
    }

    void executeWithDelays(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables,
            boolean hasDownstream) {
        waitNodeDelay(execution, nodeExecution, defaultInt(node.getStartDelaySeconds(), 0),
                "NODE_START_DELAY", "节点启动延迟");
        try {
            executeSingleNode(execution, node, nodeExecution, workflowVariables);
        } finally {
            if (hasDownstream) {
                waitNodeDelay(execution, nodeExecution, defaultInt(node.getDownstreamDelaySeconds(), 0),
                        "NODE_DOWNSTREAM_DELAY", "下游放行延迟");
            }
        }
    }

    private void waitNodeDelay(
            SchedulerExecution execution,
            SchedulerNodeExecution nodeExecution,
            int delaySeconds,
            String eventPrefix,
            String description) {
        if (delaySeconds <= 0) {
            return;
        }
        String message = description + "，等待 " + delaySeconds + " 秒";
        if ("NODE_START_DELAY".equals(eventPrefix)) {
            nodeExecution.setMessage(message);
            nodeExecutionMapper.updateById(nodeExecution);
        }
        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", eventPrefix, message);
        long deadline = System.nanoTime() + delaySeconds * 1_000_000_000L;
        while (true) {
            executionState.requireRunning(execution.getId());
            long remainingNanos = deadline - System.nanoTime();
            if (remainingNanos <= 0) {
                break;
            }
            long sleepMillis = Math.min(1000L, Math.max(1L, remainingNanos / 1_000_000L));
            ThreadSleeper.sleepOrThrow(sleepMillis, "工作流运行被中断");
        }
        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", eventPrefix + "_FINISHED",
                description + "结束");
    }

    private void executeSingleStarRocksSqlNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        Job job = jobService.getRequiredForTenant(node.getJobId(), execution.getTenantId());
        JobVersion publishedVersion = jobVersionService.latestVersionRequired(job.getId(), execution.getTenantId());
        Job runtimeJob = jobVersionService.readSnapshot(publishedVersion, job);
        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_STARROCKS_SQL_VERSION",
                "使用作业已发布版本 " + publishedVersion.getVersionName() + "（版本 ID " + publishedVersion.getId() + "）");
        String statementType = runtimeJob.getStarrocksStatementType() == null ? "QUERY" : runtimeJob.getStarrocksStatementType();
        int maxRetries = "COMMAND".equals(statementType) ? 0 : Math.max(defaultInt(node.getMaxRetries(), 0), 0);
        RuntimeException lastError = null;
        if ("COMMAND".equals(statementType) && defaultInt(node.getMaxRetries(), 0) > 0) {
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, "WARN", "NODE_RETRY_DISABLED",
                    "StarRocks 数据变更命令不自动重试，以免数据库已提交但客户端超时后重复写入");
        }
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            executionState.requireRunning(execution.getId());
            boolean retryable = true;
            nodeExecution.setRetryIndex(attempt);
            nodeExecution.setStatus(EXECUTION_STATUS_RUNNING);
            String startMessage = "COMMAND".equals(statementType)
                    ? "开始执行 StarRocks 数据变更 SQL"
                    : "开始执行 DB SQL 查询";
            nodeExecution.setMessage(attempt == 0 ? startMessage : "开始第 " + attempt + " 次重试：" + startMessage);
            nodeExecution.setStartedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, attempt == 0 ? "INFO" : "WARN",
                    attempt == 0 ? "NODE_STARROCKS_SQL_STARTED" : "NODE_RETRYING", nodeExecution.getMessage());
            try {
                String executionKey = starRocksNodeExecutionKey(nodeExecution.getId());
                String sql = variableService.renderText(runtimeJob.getContent(), execution.getTenantId(), workflowVariables, true);
                int timeoutMinutes = defaultInt(node.getTimeoutMinutes(), 0);
                SchedulerStarRocksSqlService.QuerySummary result = runtimeJob.getDataSourceConnectionId() == null
                        ? schedulerStarRocksSqlService.execute(executionKey, runtimeJob.getStarrocksConnectionId(),
                                execution.getTenantId(), sql, statementType, timeoutMinutes)
                        : schedulerStarRocksSqlService.executeDataSource(executionKey, runtimeJob.getDataSourceConnectionId(),
                                execution.getTenantId(), sql, statementType, timeoutMinutes);
                executionState.requireRunning(execution.getId());
                SchedulerResultAssertionEvaluator.Evaluation evaluation = result.command()
                        ? new SchedulerResultAssertionEvaluator.Evaluation(true, "写入成功")
                        : org.springframework.util.StringUtils.hasText(runtimeJob.getStarrocksResultAssertions())
                        ? SchedulerResultAssertionEvaluator.evaluate(result, runtimeJob.getStarrocksResultAssertions(), runtimeJob.getStarrocksAssertionLogic())
                        : new SchedulerResultAssertionEvaluator.Evaluation(true, "查询成功，未配置结果断言");
                String countMessage = result.command()
                        ? "StarRocks 写入语句执行完成，影响 " + result.affectedRows() + " 行"
                        : "DB SQL 查询完成，返回 " + (result.truncated() ? "至少 " : "") + result.rowCount() + " 行";
                if (!result.sampleRows().isEmpty()) {
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_STARROCKS_SQL_RESULT",
                            countMessage + (result.truncated() ? "（仅展示前 20 行）" : "") + "\n" + String.join("\n", result.sampleRows()));
                } else {
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_STARROCKS_SQL_RESULT", countMessage);
                }
                if (!evaluation.passed()) {
                    retryable = false;
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 结果不符合断言：" + evaluation.message());
                }
                nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                nodeExecution.setMessage(countMessage + "，" + evaluation.message());
                nodeExecution.setFinishedAt(LocalDateTime.now());
                nodeExecutionMapper.updateById(nodeExecution);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SUCCESS", nodeExecution.getMessage());
                return;
            } catch (RuntimeException e) {
                lastError = e;
            }
            String currentStatus = executionState.status(execution.getId());
            if (!EXECUTION_STATUS_RUNNING.equals(currentStatus)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        EXECUTION_STATUS_CANCELED.equals(currentStatus) ? "工作流运行已取消" : "工作流运行状态已结束");
            }
            boolean willRetry = retryable && attempt < maxRetries;
            nodeExecution.setStatus(willRetry ? EXECUTION_STATUS_RETRYING : EXECUTION_STATUS_FAILED);
            nodeExecution.setMessage(lastError == null ? "StarRocks SQL 节点运行失败" : lastError.getMessage());
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, willRetry ? "WARN" : "ERROR",
                    willRetry ? "NODE_RETRY_WAIT" : "NODE_FAILED", nodeExecution.getMessage());
            if (!willRetry) break;
            int retryInterval = Math.max(defaultInt(node.getRetryInterval(), 60), 0);
            ThreadSleeper.sleepOrThrow(retryInterval * 1000L, "调度运行被中断");
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                lastError == null ? "StarRocks SQL 节点运行失败" : lastError.getMessage());
    }

    private static String starRocksNodeExecutionKey(Long nodeExecutionId) {
        return nodeExecutionId == null ? null : "scheduler-node:" + nodeExecutionId;
    }

    private void executeSingleFlinkNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        int maxRetries = Math.max(defaultInt(node.getMaxRetries(), 0), 0);
        RuntimeException lastError = null;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            executionState.requireRunning(execution.getId());
            LocalDateTime nodeStartedAt = LocalDateTime.now();
            nodeExecution.setRetryIndex(attempt);
            nodeExecution.setStatus(EXECUTION_STATUS_RUNNING);
            nodeExecution.setMessage(attempt == 0 ? "开始提交 Flink 作业" : "开始第 " + attempt + " 次重试提交 Flink 作业");
            nodeExecution.setStartedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, attempt == 0 ? "INFO" : "WARN", attempt == 0 ? "NODE_SUBMITTING" : "NODE_RETRYING", nodeExecution.getMessage());

            try {
                Job runtimeJob = jobRuntimeService.startLatestPublishedJobForTenant(
                        node.getJobId(),
                        execution.getTenantId(),
                        workflowVariables,
                        execution.getCreatedBy(),
                        execution.getTriggerType());
                executionState.requireRunning(execution.getId());
                nodeExecution.setFlinkRuntimeJobId(runtimeJob.getFlinkJobId());
                boolean streamingJob = "STREAMING".equalsIgnoreCase(runtimeJob.getRuntimeMode());
                String runtimeReference = StringUtils.hasText(runtimeJob.getFlinkJobId())
                        ? "Flink Job ID: " + runtimeJob.getFlinkJobId()
                        : StringUtils.hasText(runtimeJob.getK8sDeploymentName())
                                ? "K8s Deployment: " + runtimeJob.getK8sDeploymentName()
                                : "Flink Job ID 尚未分配";
                if (streamingJob) {
                    nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                    nodeExecution.setMessage("Flink 流作业已提交，工作流继续执行；运行状态请在作业列表查看（" + runtimeReference + "）");
                    nodeExecution.setFinishedAt(LocalDateTime.now());
                } else {
                    nodeExecution.setMessage("Flink 批作业已提交，等待运行终态（" + runtimeReference + "）");
                }
                nodeExecutionMapper.updateById(nodeExecution);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO",
                        streamingJob ? "NODE_STREAMING_SUBMITTED" : "NODE_SUBMITTED", nodeExecution.getMessage());

                if (streamingJob) {
                    return;
                }

                Job finishedJob = waitForTerminalJobStatus(runtimeJob, node, execution.getId(), execution.getTenantId(), nodeExecution, nodeStartedAt);
                if (FLINK_STATUS_FINISHED.equals(finishedJob.getStatus())) {
                    nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                    String flinkJobId = nodeExecution.getFlinkRuntimeJobId();
                    if (flinkJobId == null || flinkJobId.isBlank()) {
                        flinkJobId = finishedJob.getFlinkJobId();
                    }
                    nodeExecution.setMessage("Flink 作业运行完成: " + flinkJobId);
                    nodeExecution.setFinishedAt(LocalDateTime.now());
                    nodeExecutionMapper.updateById(nodeExecution);
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SUCCESS", nodeExecution.getMessage());
                    return;
                }
                lastError = new BusinessException(
                        ResultCode.BAD_REQUEST.getCode(),
                        "节点 " + node.getJobName() + " 运行失败，Flink 状态: " + finishedJob.getStatus());
            } catch (RuntimeException e) {
                lastError = e;
            }

            String currentStatus = executionState.status(execution.getId());
            if (!EXECUTION_STATUS_RUNNING.equals(currentStatus)) {
                if (EXECUTION_STATUS_CANCELED.equals(currentStatus)
                        && nodeExecution.getFlinkRuntimeJobId() != null) {
                    cancelNodeRuntimeJobQuietly(nodeExecution);
                }
                throw new BusinessException(
                        ResultCode.BAD_REQUEST.getCode(),
                        EXECUTION_STATUS_CANCELED.equals(currentStatus) ? "工作流运行已取消" : "工作流运行状态已结束");
            }

            boolean retryable = isRetryableNodeSubmitError(lastError);
            boolean willRetry = retryable && attempt < maxRetries;
            nodeExecution.setStatus(willRetry ? EXECUTION_STATUS_RETRYING : EXECUTION_STATUS_FAILED);
            nodeExecution.setMessage(lastError == null ? "节点运行失败" : lastError.getMessage());
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, willRetry ? "WARN" : "ERROR", willRetry ? "NODE_RETRY_WAIT" : "NODE_FAILED", nodeExecution.getMessage());

            if (willRetry) {
                int retryInterval = Math.max(defaultInt(node.getRetryInterval(), 60), 0);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_RETRY_SLEEP", "等待 " + retryInterval + " 秒后重试");
                ThreadSleeper.sleepOrThrow(retryInterval * 1000L, "调度运行被中断");
            } else if (!retryable) {
                break;
            }
        }

        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                lastError == null ? "节点 " + node.getJobName() + " 运行失败" : lastError.getMessage());
    }

    private void executeSingleShellNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        int maxRetries = Math.max(defaultInt(node.getMaxRetries(), 0), 0);
        RuntimeException lastError = null;
        LocalDateTime alertStartedAt = null;
        String alertOutput = null;
        Job shellSnapshot = null;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            executionState.requireRunning(execution.getId());
            if (alertStartedAt == null) {
                alertStartedAt = LocalDateTime.now();
            }
            nodeExecution.setRetryIndex(attempt);
            nodeExecution.setStatus(EXECUTION_STATUS_RUNNING);
            nodeExecution.setMessage(attempt == 0 ? "开始执行远程 Shell 脚本" : "开始第 " + attempt + " 次重试执行远程 Shell 脚本");
            nodeExecution.setStartedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, attempt == 0 ? "INFO" : "WARN",
                    attempt == 0 ? "NODE_SHELL_STARTED" : "NODE_RETRYING", nodeExecution.getMessage());
            try {
                if (shellSnapshot == null) {
                    Job shellJob = jobService.getRequiredForTenant(node.getJobId(), execution.getTenantId());
                    JobVersion publishedVersion = jobVersionService.latestVersionRequired(
                            shellJob.getId(), execution.getTenantId());
                    shellSnapshot = jobVersionService.readSnapshot(publishedVersion, shellJob);
                    if (!NODE_TYPE_SHELL.equalsIgnoreCase(shellSnapshot.getJobType())) {
                        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业最新发布版本的作业类型不匹配");
                    }
                    nodeExecution.setServerConnectionId(shellSnapshot.getServerConnectionId());
                    nodeExecutionMapper.updateById(nodeExecution);
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SHELL_VERSION",
                            "使用 Shell 作业已发布版本 " + publishedVersion.getVersionName()
                                    + "（版本 ID " + publishedVersion.getId() + "）");
                }
                RemoteShellExecutionService.ShellResult result = remoteShellExecutionService.executeScript(
                        RemoteShellExecutionService.schedulerNodeExecutionKey(nodeExecution.getId()),
                        shellSnapshot.getServerConnectionId(), execution.getTenantId(),
                        shellSnapshot.getContent(), shellSnapshot.getShellWorkingDirectory(), workflowVariables,
                        defaultInt(node.getTimeoutMinutes(), 0));
                appendShellOutput(execution, nodeExecution, "STDOUT", result.stdout(), result.stdoutTruncated());
                appendShellOutput(execution, nodeExecution, "STDERR", result.stderr(), result.stderrTruncated());
                alertOutput = shellAlertOutput(result.stdout(), result.stderr());
                executionState.requireRunning(execution.getId());
                if (result.exitCode() == 0) {
                    nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                    nodeExecution.setMessage("远程 Shell 脚本执行成功，退出码 0");
                    nodeExecution.setFinishedAt(LocalDateTime.now());
                    nodeExecutionMapper.updateById(nodeExecution);
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SUCCESS", nodeExecution.getMessage());
                    notifyShellJobAlert(node, execution, JobStatus.FINISHED.value(), alertOutput,
                            alertStartedAt, nodeExecution.getFinishedAt(), shellSnapshot);
                    return;
                }
                lastError = new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "节点 " + node.getJobName() + " Shell 脚本执行失败，退出码 " + result.exitCode());
            } catch (RuntimeException e) {
                lastError = e;
                alertOutput = e.getMessage();
            }

            String currentStatus = executionState.status(execution.getId());
            if (!EXECUTION_STATUS_RUNNING.equals(currentStatus)) {
                if (EXECUTION_STATUS_CANCELED.equals(currentStatus)) {
                    notifyShellJobAlert(node, execution, JobStatus.CANCELED.value(), alertOutput,
                            alertStartedAt, LocalDateTime.now(), shellSnapshot);
                }
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        EXECUTION_STATUS_CANCELED.equals(currentStatus) ? "工作流运行已取消" : "工作流运行状态已结束");
            }
            boolean willRetry = attempt < maxRetries;
            nodeExecution.setStatus(willRetry ? EXECUTION_STATUS_RETRYING : EXECUTION_STATUS_FAILED);
            nodeExecution.setMessage(lastError == null ? "Shell 节点运行失败" : lastError.getMessage());
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, willRetry ? "WARN" : "ERROR",
                    willRetry ? "NODE_RETRY_WAIT" : "NODE_FAILED", nodeExecution.getMessage());
            if (willRetry) {
                int retryInterval = Math.max(defaultInt(node.getRetryInterval(), 60), 0);
                ThreadSleeper.sleepOrThrow(retryInterval * 1000L, "调度运行被中断");
            }
        }
        notifyShellJobAlert(node, execution, JobStatus.FAILED.value(),
                StringUtils.hasText(alertOutput) ? alertOutput : (lastError == null ? null : lastError.getMessage()),
                alertStartedAt, LocalDateTime.now(), shellSnapshot);
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                lastError == null ? "节点 " + node.getJobName() + " 运行失败" : lastError.getMessage());
    }

    private void notifyShellJobAlert(
            SchedulerWorkflowNode node,
            SchedulerExecution execution,
            String status,
            String output,
            LocalDateTime startTime,
            LocalDateTime endTime,
            Job shellSnapshot) {
        try {
            Job job = jobService.getRequiredForTenant(node.getJobId(), execution.getTenantId());
            jobAlertService.notifySchedulerShellStatusChange(
                    job, status, output, startTime, endTime, execution.getCreatedBy(), shellSnapshot,
                    execution.getTriggerType());
        } catch (Exception e) {
            log.warn("Failed to send scheduler Shell job alert: workflowId={}, jobId={}, status={}, error={}",
                    execution.getWorkflowId(), node.getJobId(), status, e.getMessage());
        }
    }

    private static String shellAlertOutput(String stdout, String stderr) {
        String output = StringUtils.hasText(stdout) ? stdout.trim() : "";
        if (StringUtils.hasText(stderr)) {
            output = output.isEmpty() ? stderr.trim() : output + "\n" + stderr.trim();
        }
        return output.isEmpty() ? null : output;
    }

    private void appendShellOutput(
            SchedulerExecution execution,
            SchedulerNodeExecution nodeExecution,
            String stream,
            String output,
            boolean truncated) {
        if (output == null || output.isBlank()) {
            return;
        }
        String suffix = truncated ? "\n[输出超过 1 MiB，已截断]" : "";
        executionLogService.appendNodeExecutionLog(execution, nodeExecution,
                "STDERR".equals(stream) ? "WARN" : "INFO", "NODE_SHELL_" + stream, output + suffix);
    }

    private boolean isRetryableNodeSubmitError(RuntimeException error) {
        if (error == null) {
            return true;
        }
        String message = error.getMessage();
        if (message == null) {
            return true;
        }
        return !message.contains("作业还没有发布版本")
                && !message.contains("当前作业存在未发布改动")
                // The remote Gateway may have accepted an INSERT while its
                // operation status is still RUNNING. Retrying here can create
                // a duplicate Flink job; require manual recovery instead.
                && !message.contains("等待 Flink SQL Gateway 执行超时");
    }

    private Job waitForTerminalJobStatus(
            Job job,
            SchedulerWorkflowNode node,
            Long executionId,
            Long tenantId,
            SchedulerNodeExecution nodeExecution,
            LocalDateTime startedAt) {
        int timeoutMinutes = defaultInt(node.getTimeoutMinutes(), 0);
        LocalDateTime deadline = resolveNodeDeadline(startedAt, timeoutMinutes);
        Job current = job;
        while (deadline == null || LocalDateTime.now().isBefore(deadline)) {
            executionState.requireRunning(executionId);
            current = jobStatusSyncService.syncJobStatusForTenant(current, tenantId);
            executionState.requireRunning(executionId);
            if (isTerminalFlinkStatus(current.getStatus())) {
                executionLogService.appendNodeExecutionLog(null, nodeExecution, "INFO", "NODE_FLINK_TERMINAL", "Flink 作业进入终态: " + current.getStatus());
                return current;
            }
            ThreadSleeper.sleepOrThrow(2000L, "调度运行被中断");
        }
        if (TIMEOUT_POLICY_KILL_AND_ALARM.equals(node.getOnTimeout())) {
            cancelNodeRuntimeJobQuietly(nodeExecution);
            executionLogService.appendNodeExecutionLog(null, nodeExecution, "WARN", "NODE_TIMEOUT_KILLED", "节点运行超时，已取消 Flink 作业");
        } else {
            executionLogService.appendNodeExecutionLog(null, nodeExecution, "WARN", "NODE_TIMEOUT_ALARM_ONLY", "节点运行超时，未主动取消 Flink 作业");
        }
        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                "节点 " + node.getJobName() + " 运行超时，超过 " + timeoutMinutes + " 分钟未完成");
    }

    private static boolean isTerminalFlinkStatus(String status) {
        return FLINK_STATUS_FINISHED.equals(status)
                || FLINK_STATUS_FAILED.equals(status)
                || FLINK_STATUS_CANCELED.equals(status)
                || FLINK_STATUS_SUSPENDED.equals(status);
    }

    static LocalDateTime resolveNodeDeadline(LocalDateTime startedAt, int timeoutMinutes) {
        return timeoutMinutes > 0 ? startedAt.plusMinutes(timeoutMinutes) : null;
    }

    private static Integer defaultInt(Integer value, Integer fallback) {
        return value == null ? fallback : value;
    }
}
