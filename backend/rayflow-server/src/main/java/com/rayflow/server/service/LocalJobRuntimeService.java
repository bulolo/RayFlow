package com.rayflow.server.service;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.enums.JobStatus;
import jakarta.annotation.Resource;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

@Slf4j
@Service
@RequiredArgsConstructor
public class LocalJobRuntimeService {

    private final JobMapper jobMapper;
    private final JobRuntimeStateStore runtimeState;
    private final JobExecutionService jobExecutionService;
    private final JobRuntimeHistoryPruner historyPruner;
    private final JobAlertService jobAlertService;
    private final RemoteShellExecutionService remoteShellExecutionService;
    private final SchedulerStarRocksSqlService starRocksSqlService;
    private final ObjectMapper objectMapper;

    @Resource(name = "shellJobTaskExecutor")
    private Executor shellJobExecutor;

    JobExecution startShellJob(Job job, Job runtimeJob, Long tenantId, JobVersion version, Long operatorId) {
        JobDefinitionPolicy.normalize(runtimeJob);
        if (runtimeJob.getServerConnectionId() == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业未绑定目标服务器");
        }
        JobExecution execution = jobExecutionService.createSubmitting(
                job.getId(),
                version == null ? null : version.getId(),
                version == null ? null : version.getVersionName(),
                tenantId,
                operatorId == null ? job.getCreatedBy() : operatorId,
                null);
        historyPruner.prune(job.getId(), tenantId);
        jobExecutionService.attachSubmitPayload(execution, shellSubmitPayload(runtimeJob, version));
        prepareLocalExecution(job, execution);

        Runnable executionTask = () -> executeShellJob(job.getId(), tenantId, execution, runtimeJob);
        dispatchAfterCommit(() -> dispatchShellExecution(job.getId(), execution, executionTask));
        return execution;
    }

    JobExecution startStarRocksSqlJob(Job job, Job runtimeJob, Long tenantId, JobVersion version, Long operatorId) {
        JobExecution execution = jobExecutionService.createSubmitting(
                job.getId(), version == null ? null : version.getId(), version == null ? null : version.getVersionName(),
                tenantId, operatorId == null ? job.getCreatedBy() : operatorId, null);
        historyPruner.prune(job.getId(), tenantId);
        jobExecutionService.attachSubmitPayload(execution, starRocksSqlSubmitPayload(runtimeJob, version));
        prepareLocalExecution(job, execution);

        Runnable task = () -> executeStarRocksSqlJob(job.getId(), tenantId, execution, runtimeJob);
        dispatchAfterCommit(() -> dispatchStarRocksSqlExecution(job.getId(), execution, task));
        return execution;
    }

    private void prepareLocalExecution(Job job, JobExecution execution) {
        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(JobStatus.SUBMITTING.value());
        runtimeState.persistTrackingState(job, true);
    }

    private static void dispatchAfterCommit(Runnable dispatch) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    dispatch.run();
                }
            });
        } else {
            dispatch.run();
        }
    }

    private void dispatchShellExecution(Long jobId, JobExecution execution, Runnable executionTask) {
        try {
            shellJobExecutor.execute(executionTask);
        } catch (RejectedExecutionException e) {
            String message = "Shell 执行器繁忙，任务未能进入运行队列，请稍后重试";
            if (jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FAILED.value(), message)) {
                updateJobStatus(jobId, execution.getId(), JobStatus.FAILED.value());
            }
            log.warn("Shell job dispatch rejected: jobId={}, executionId={}", jobId, execution.getId());
        }
    }

    private void dispatchStarRocksSqlExecution(Long jobId, JobExecution execution, Runnable task) {
        try {
            shellJobExecutor.execute(task);
        } catch (RejectedExecutionException e) {
            String message = "StarRocks SQL 执行器繁忙，请稍后重试";
            if (jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FAILED.value(), message)) {
                updateJobStatus(jobId, execution.getId(), JobStatus.FAILED.value(), message);
            }
            log.warn("StarRocks SQL dispatch rejected: jobId={}, executionId={}", jobId, execution.getId());
        }
    }

    private void executeStarRocksSqlJob(Long jobId, Long tenantId, JobExecution execution, Job runtimeJob) {
        try {
            if (!jobExecutionService.markLocalRunningIfSubmitting(execution)) {
                return;
            }
            updateJobStatus(jobId, execution.getId(), JobStatus.RUNNING.value());
            String executionKey = starRocksJobExecutionKey(execution.getId());
            var result = runtimeJob.getDataSourceConnectionId() == null
                    ? starRocksSqlService.execute(executionKey, runtimeJob.getStarrocksConnectionId(), tenantId,
                            runtimeJob.getContent(), runtimeJob.getStarrocksStatementType(), 0)
                    : starRocksSqlService.executeDataSource(executionKey, runtimeJob.getDataSourceConnectionId(), tenantId,
                            runtimeJob.getContent(), runtimeJob.getStarrocksStatementType(), 0);
            String details = "COMMAND".equals(runtimeJob.getStarrocksStatementType())
                    ? "影响行数：" + result.affectedRows()
                    : "返回行数：" + result.rowCount() + "\n" + String.join("\n", result.sampleRows());
            if ("QUERY".equals(runtimeJob.getStarrocksStatementType())
                    && StringUtils.hasText(runtimeJob.getStarrocksResultAssertions())) {
                var evaluation = SchedulerResultAssertionEvaluator.evaluate(
                        result, runtimeJob.getStarrocksResultAssertions(), runtimeJob.getStarrocksAssertionLogic());
                if (!evaluation.passed()) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                            "StarRocks SQL 结果断言失败：" + evaluation.message() + "\n" + details);
                }
                details = "断言通过：" + evaluation.message() + "\n" + details;
            } else if ("QUERY".equals(runtimeJob.getStarrocksStatementType())) {
                details = "SQL 执行成功，未配置结果断言\n" + details;
            }
            if (!jobExecutionService.isCanceled(execution.getId())
                    && jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FINISHED.value(), details)) {
                updateJobStatus(jobId, execution.getId(), JobStatus.FINISHED.value(), details);
            }
        } catch (Exception e) {
            if (jobExecutionService.isCanceled(execution.getId())) {
                return;
            }
            String error = (runtimeJob.getDataSourceConnectionId() == null ? "StarRocks SQL 执行失败：" : "DB SQL 执行失败：")
                    + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            if (jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FAILED.value(), error)) {
                updateJobStatus(jobId, execution.getId(), JobStatus.FAILED.value(), error);
            }
            log.warn("StarRocks SQL execution failed: jobId={}, executionId={}", jobId, execution.getId(), e);
        }
    }

    private void executeShellJob(Long jobId, Long tenantId, JobExecution execution, Job runtimeJob) {
        try {
            if (!jobExecutionService.markLocalRunningIfSubmitting(execution)) {
                return;
            }
            updateJobStatus(jobId, execution.getId(), JobStatus.RUNNING.value());
            RemoteShellExecutionService.ShellResult result = remoteShellExecutionService.executeScript(
                    RemoteShellExecutionService.jobExecutionKey(execution.getId()),
                    runtimeJob.getServerConnectionId(),
                    tenantId,
                    runtimeJob.getContent(),
                    runtimeJob.getShellWorkingDirectory(),
                    Map.of(),
                    0);
            if (jobExecutionService.isCanceled(execution.getId())) {
                return;
            }
            String output = shellOutput(result);
            String terminalStatus = result.exitCode() == 0
                    ? JobStatus.FINISHED.value() : JobStatus.FAILED.value();
            if (jobExecutionService.markLocalTerminalIfActive(execution, terminalStatus, output)) {
                updateJobStatus(jobId, execution.getId(), terminalStatus, output);
            }
        } catch (Exception e) {
            if (jobExecutionService.isCanceled(execution.getId())) {
                return;
            }
            String error = "远程 Shell 执行失败: "
                    + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            if (jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FAILED.value(), error)) {
                updateJobStatus(jobId, execution.getId(), JobStatus.FAILED.value(), error);
            }
            log.warn("Shell job execution failed: jobId={}, executionId={}", jobId, execution.getId(), e);
        }
    }

    private void updateJobStatus(Long jobId, Long executionId, String status) {
        updateJobStatus(jobId, executionId, status, null);
    }

    private void updateJobStatus(Long jobId, Long executionId, String status, String errorLog) {
        Job current = jobMapper.selectById(jobId);
        if (current == null || !Objects.equals(current.getCurrentExecutionId(), executionId)) {
            return;
        }
        String previousStatus = current.getStatus();
        int updated = jobMapper.update(null, new LambdaUpdateWrapper<Job>()
                .eq(Job::getId, jobId)
                .eq(Job::getCurrentExecutionId, executionId)
                .in(Job::getStatus, JobStatus.SUBMITTING.value(), JobStatus.RUNNING.value())
                .set(Job::getStatus, status)
                .set(Job::getFlinkJobId, null)
                .set(Job::getK8sDeploymentName, null));
        if (updated != 1) {
            return;
        }
        current.setStatus(status);
        jobAlertService.notifyStatusChange(current, previousStatus, status, null, errorLog);
    }

    private String shellSubmitPayload(Job runtimeJob, JobVersion version) {
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("submitter", "SSH");
            payload.put("jobType", "SHELL");
            payload.put("serverConnectionId", runtimeJob.getServerConnectionId());
            payload.put("shellWorkingDirectory", Objects.toString(runtimeJob.getShellWorkingDirectory(), ""));
            payload.put("versionName", version == null ? "草稿" : version.getVersionName());
            return objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 运行信息序列化失败");
        }
    }

    private String starRocksSqlSubmitPayload(Job runtimeJob, JobVersion version) {
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("submitter", runtimeJob.getDataSourceConnectionId() == null ? "STARROCKS_JDBC" : "DATABASE_JDBC");
            payload.put("jobType", "DB_SQL");
            payload.put("starrocksConnectionId", runtimeJob.getStarrocksConnectionId());
            if (runtimeJob.getDataSourceConnectionId() != null) {
                payload.put("dataSourceConnectionId", runtimeJob.getDataSourceConnectionId());
            }
            payload.put("starrocksStatementType", runtimeJob.getStarrocksStatementType());
            payload.put("versionName", version == null ? "草稿" : version.getVersionName());
            return objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 运行信息序列化失败");
        }
    }

    private static String shellOutput(RemoteShellExecutionService.ShellResult result) {
        StringBuilder output = new StringBuilder();
        if (StringUtils.hasText(result.stdout())) {
            output.append(result.stdout());
            if (result.stdoutTruncated()) {
                output.append("\n[stdout 已截断]");
            }
        }
        if (StringUtils.hasText(result.stderr())) {
            if (!output.isEmpty()) {
                output.append("\n");
            }
            output.append("[stderr]\n").append(result.stderr());
            if (result.stderrTruncated()) {
                output.append("\n[stderr 已截断]");
            }
        }
        if (!output.isEmpty() && output.charAt(output.length() - 1) != '\n') {
            output.append('\n');
        }
        return output.append("[exit-code] ").append(result.exitCode()).toString();
    }

    boolean isShellExecution(JobExecution execution, Job job) {
        return isLocalExecutionType(execution, job, "SHELL");
    }

    boolean isStarRocksSqlExecution(JobExecution execution, Job job) {
        return isLocalExecutionType(execution, job, "DB_SQL");
    }

    private boolean isLocalExecutionType(JobExecution execution, Job job, String type) {
        if (execution != null && StringUtils.hasText(execution.getSubmitPayload())) {
            try {
                String runtimeJobType = objectMapper.readTree(execution.getSubmitPayload()).path("jobType").asText();
                if (StringUtils.hasText(runtimeJobType)) {
                    return type.equalsIgnoreCase(JobTypeCompatibility.normalizeType(runtimeJobType));
                }
            } catch (Exception e) {
                log.warn("Failed to read job type from execution payload: executionId={}", execution.getId(), e);
            }
        }
        return job != null && type.equalsIgnoreCase(job.getJobType());
    }

    void cancelShellJob(Job job, Long operatorId, String reason) {
        if (!JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业当前未在运行");
        }
        String previousStatus = job.getStatus();
        job.setStatus(JobStatus.CANCELED.value());
        jobExecutionService.syncCanceled(job.getCurrentExecutionId(), reason);
        runtimeState.persistTrackingState(job, true);
        remoteShellExecutionService.cancelExecution(RemoteShellExecutionService.jobExecutionKey(job.getCurrentExecutionId()));
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.CANCELED.value(), null, reason, operatorId);
        log.info("Shell job canceled: id={}, executionId={}", job.getId(), job.getCurrentExecutionId());
    }

    void cancelStarRocksSqlJob(Job job, Long operatorId, String reason) {
        if (!JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 作业当前未在运行");
        }
        String previousStatus = job.getStatus();
        starRocksSqlService.cancelExecution(starRocksJobExecutionKey(job.getCurrentExecutionId()));
        job.setStatus(JobStatus.CANCELED.value());
        jobExecutionService.syncCanceled(job.getCurrentExecutionId(), reason);
        runtimeState.persistTrackingState(job, true);
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.CANCELED.value(), null, reason, operatorId);
    }

    void cancelUnderlyingExecution(JobExecution execution, Job job) {
        if (isShellExecution(execution, job)) {
            remoteShellExecutionService.cancelExecution(RemoteShellExecutionService.jobExecutionKey(job.getCurrentExecutionId()));
        } else if (isStarRocksSqlExecution(execution, job)) {
            starRocksSqlService.cancelExecution(starRocksJobExecutionKey(job.getCurrentExecutionId()));
        }
    }

    private static String starRocksJobExecutionKey(Long executionId) {
        return executionId == null ? null : "job:" + executionId;
    }
}
