package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.model.response.job.JobResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class JobAlertService {

    static final String FLINK_RESTART_ALERT = "Flink 作业重启告警";
    static final String POD_RESTART_ALERT = "Kubernetes Pod 容器重启告警";
    static final String JOB_MANAGER_OOM_ALERT = "JobManager 内存超限告警";

    private static final String SCHEDULE_ACTOR_NAME = "系统调度";

    private final NotificationChannelService notificationChannelService;
    private final JobExecutionService jobExecutionService;
    private final JobVersionMapper jobVersionMapper;
    private final ObjectMapper objectMapper;
    private final UserService userService;
    private final FlinkClusterService flinkClusterService;
    private final AlertTimeFormatter alertTimeFormatter;

    public void notifyStatusChange(Job job, String previousStatus, String currentStatus, String flinkJobId) {
        notifyStatusChange(job, previousStatus, currentStatus, flinkJobId, null, null);
    }

    public void notifyStatusChange(Job job, String previousStatus, String currentStatus, String flinkJobId, String errorLog) {
        notifyStatusChange(job, previousStatus, currentStatus, flinkJobId, errorLog, null);
    }

    public void notifyStatusChange(
            Job job,
            String previousStatus,
            String currentStatus,
            String flinkJobId,
            String errorLog,
            Long operatorUserId) {
        if (job == null || !isAlertStatus(currentStatus)) {
            return;
        }
        JobExecution execution = resolveCurrentExecution(job);
        // Draft debug runs have no published version and are intentionally silent.
        // They are developer feedback loops, not production executions.
        if (isDraftDebugExecution(execution)) {
            return;
        }
        Job alertJob = resolveAlertJob(job, execution);
        sendStatusAlert(job, alertJob, execution, previousStatus, currentStatus, flinkJobId, errorLog,
                resolveActorName(job, execution, operatorUserId));
    }

    /** Sends the job's configured alert for a Shell job executed as a scheduler node. */
    public void notifySchedulerShellStatusChange(Job job, String currentStatus, String output,
                                               LocalDateTime startTime, LocalDateTime endTime,
                                               Long operatorUserId, Job versionSnapshot, String triggerType) {
        if (job == null || !"SHELL".equalsIgnoreCase(job.getJobType()) || !isAlertStatus(currentStatus)) {
            return;
        }

        JobExecution execution = new JobExecution();
        execution.setStartTime(startTime);
        execution.setEndTime(endTime);
        execution.setCreatedBy(operatorUserId);

        Job alertJob = versionSnapshot == null ? job : versionSnapshot;
        if (versionSnapshot == null) {
            JobVersion version = jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                    .eq(JobVersion::getJobId, job.getId())
                    .eq(JobVersion::getTenantId, job.getTenantId())
                    .orderByDesc(JobVersion::getVersionNo)
                    .last("LIMIT 1"));
            if (version != null) {
                execution.setVersionId(version.getId());
                alertJob = resolveAlertJob(job, execution);
            }
        }

        sendStatusAlert(job, alertJob, execution, JobStatus.RUNNING.value(), currentStatus, null, output,
                "SCHEDULE".equalsIgnoreCase(triggerType)
                        ? SCHEDULE_ACTOR_NAME
                        : actorName(operatorUserId != null ? operatorUserId : job.getCreatedBy()));
    }

    private void sendStatusAlert(
            Job job,
            Job alertJob,
            JobExecution execution,
            String previousStatus,
            String currentStatus,
            String flinkJobId,
            String errorLog,
            String actorName) {
        if (alertJob == null || alertJob.getAlertChannelId() == null
                || !rules(alertJob).contains(normalize(currentStatus))) {
            return;
        }
        boolean databaseSql = "DB_SQL".equalsIgnoreCase(alertJob.getJobType());
        boolean shell = "SHELL".equalsIgnoreCase(alertJob.getJobType());
        String title = String.format(databaseSql ? "[DB SQL 作业] %s" : shell ? "[Shell 作业] %s" : "[Flink作业] %s",
                eventName(currentStatus));
        String content = buildContent(alertJob, execution, previousStatus, currentStatus, flinkJobId, errorLog, actorName);
        try {
            notificationChannelService.sendAlert(alertJob.getAlertChannelId(), title, content,
                    databaseSql ? NotificationRecordService.DB_SQL_JOB_SOURCE : shell ? "SHELL_JOB" : "FLINK_JOB",
                    job.getId(), alertJob.getJobName(), alertJob.getAlertRecipients());
        } catch (Exception e) {
            log.error("[JobAlertService] failed to send job alert: jobId={}, channelId={}, status={}, error={}",
                    job.getId(), alertJob.getAlertChannelId(), currentStatus, e.getMessage());
        }
    }

    private boolean isDraftDebugExecution(JobExecution execution) {
        if (execution == null || execution.getVersionId() != null || execution.getId() == null) {
            return false;
        }
        // Summary queries deliberately omit the potentially large submit payload.
        // Load the narrow runtime reference before deciding whether this is a draft run.
        JobExecution runtimeReference = jobExecutionService.getRuntimeReferenceById(execution.getId());
        if (runtimeReference == null || !StringUtils.hasText(runtimeReference.getSubmitPayload())) {
            return false;
        }
        try {
            JsonNode payload = objectMapper.readTree(runtimeReference.getSubmitPayload());
            return "草稿".equals(payload.path("versionName").asText());
        } catch (Exception e) {
            return false;
        }
    }

    public void notifyRestart(
            Job job,
            Long executionId,
            String previousStatus,
            String flinkJobId,
            String errorLog) {
        notifyRuntimeIncident(job, executionId, previousStatus, "RESTARTING", flinkJobId, errorLog, FLINK_RESTART_ALERT);
    }

    public void notifyRuntimeIncident(
            Job job,
            Long executionId,
            String previousStatus,
            String currentStatus,
            String flinkJobId,
            String errorLog,
            String eventName) {
        if (job == null) {
            return;
        }
        JobExecution execution = executionId == null
                ? resolveCurrentExecution(job)
                : jobExecutionService.getSummaryById(executionId);
        if (isDraftDebugExecution(execution)) {
            return;
        }
        Job alertJob = resolveAlertJob(job, execution);
        if (alertJob.getAlertChannelId() == null || !rules(alertJob).contains(JobStatus.FAILED.value())) {
            return;
        }
        boolean shell = "SHELL".equalsIgnoreCase(alertJob.getJobType());
        String title = (shell ? "[Shell 作业] " : "[Flink作业] ") + eventName;
        String content = buildContent(
                alertJob,
                execution,
                StringUtils.hasText(previousStatus) ? previousStatus : JobStatus.RUNNING.value(),
                currentStatus,
                flinkJobId,
                errorLog,
                FLINK_RESTART_ALERT.equals(eventName) ? "Flink 自动恢复" : "Kubernetes");
        try {
            notificationChannelService.sendAlert(alertJob.getAlertChannelId(),
                    title,
                    content,
                    shell ? "SHELL_JOB" : "FLINK_JOB",
                    job.getId(),
                    alertJob.getJobName(), alertJob.getAlertRecipients());
        } catch (Exception e) {
            log.error("[JobAlertService] failed to send runtime alert: jobId={}, channelId={}, error={}",
                    job.getId(), alertJob.getAlertChannelId(), e.getMessage());
        }
    }

    private JobExecution resolveCurrentExecution(Job job) {
        if (job == null || job.getCurrentExecutionId() == null) {
            return null;
        }
        return jobExecutionService.getSummaryById(job.getCurrentExecutionId());
    }

    private Job resolveAlertJob(Job currentJob, JobExecution execution) {
        if (currentJob == null || execution == null) {
            return currentJob;
        }
        if (execution.getVersionId() == null) {
            return resolveDraftExecutionAlertJob(currentJob, execution);
        }
        JobVersion version = jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getId, execution.getVersionId())
                .eq(JobVersion::getJobId, currentJob.getId())
                .eq(JobVersion::getTenantId, currentJob.getTenantId())
                .last("LIMIT 1"));
        if (version == null || !StringUtils.hasText(version.getSnapshotJson())) {
            return withoutDraftRecipients(currentJob);
        }
        try {
            JsonNode snapshotNode = objectMapper.readTree(version.getSnapshotJson());
            JobResponse snapshot = objectMapper.readValue(version.getSnapshotJson(), JobResponse.class);
            Job alertJob = copyCurrentIdentity(currentJob);
            alertJob.setJobName(StringUtils.hasText(snapshot.getJobName()) ? snapshot.getJobName() : currentJob.getJobName());
            alertJob.setJobType(StringUtils.hasText(snapshot.getJobType()) ? snapshot.getJobType() : currentJob.getJobType());
            alertJob.setStarrocksConnectionId(snapshot.getStarrocksConnectionId());
            alertJob.setDataSourceConnectionId(snapshot.getDataSourceConnectionId());
            alertJob.setDatabaseSqlStatementType(snapshot.getDatabaseSqlStatementType());
            alertJob.setServerConnectionId(snapshotNode.has("serverConnectionId")
                    ? snapshot.getServerConnectionId() : currentJob.getServerConnectionId());
            alertJob.setClusterId(snapshotNode.has("clusterId") ? snapshot.getClusterId() : currentJob.getClusterId());
            alertJob.setSubmitType(snapshotNode.has("submitType") ? snapshot.getSubmitType() : currentJob.getSubmitType());
            alertJob.setExecutionMode(snapshotNode.has("executionMode") ? snapshot.getExecutionMode() : currentJob.getExecutionMode());
            alertJob.setAlertChannelId(snapshotNode.has("alertChannelId") ? snapshot.getAlertChannelId() : currentJob.getAlertChannelId());
            alertJob.setAlertRule(snapshotNode.has("alertRule") ? snapshot.getAlertRule() : currentJob.getAlertRule());
            alertJob.setAlertRecipients(snapshot.getAlertRecipients());
            return alertJob;
        } catch (Exception e) {
            log.warn("[JobAlertService] failed to read version alert snapshot: jobId={}, versionId={}, error={}",
                    currentJob.getId(), execution.getVersionId(), e.getMessage());
            return withoutDraftRecipients(currentJob);
        }
    }

    private Job resolveDraftExecutionAlertJob(Job currentJob, JobExecution execution) {
        JobExecution runtimeReference = jobExecutionService.getRuntimeReferenceById(execution.getId());
        if (runtimeReference == null || !StringUtils.hasText(runtimeReference.getSubmitPayload())) {
            return currentJob;
        }
        try {
            JsonNode payload = objectMapper.readTree(runtimeReference.getSubmitPayload());
            Job alertJob = copyCurrentIdentity(currentJob);
            if (payload.hasNonNull("jobName")) alertJob.setJobName(payload.path("jobName").asText());
            if (payload.hasNonNull("clusterId")) alertJob.setClusterId(payload.path("clusterId").asLong());
            if (payload.hasNonNull("submitter")) alertJob.setSubmitType(payload.path("submitter").asText());
            if (payload.hasNonNull("executionMode")) alertJob.setExecutionMode(payload.path("executionMode").asText());
            if (payload.has("alertChannelId")) {
                alertJob.setAlertChannelId(payload.path("alertChannelId").isNull()
                        ? null : payload.path("alertChannelId").asLong());
            }
            if (payload.hasNonNull("alertRule")) alertJob.setAlertRule(payload.path("alertRule").asText());
            alertJob.setAlertRecipients(payload.path("alertRecipients").asText(""));
            return alertJob;
        } catch (Exception e) {
            log.warn("[JobAlertService] failed to read draft execution alert snapshot: executionId={}, error={}",
                    execution.getId(), e.getMessage());
            return currentJob;
        }
    }

    private static Job withoutDraftRecipients(Job currentJob) {
        Job fallback = new Job();
        org.springframework.beans.BeanUtils.copyProperties(currentJob, fallback);
        fallback.setAlertRecipients("");
        return fallback;
    }

    private static Job copyCurrentIdentity(Job currentJob) {
        Job copy = new Job();
        copy.setId(currentJob.getId());
        copy.setTenantId(currentJob.getTenantId());
        copy.setJobName(currentJob.getJobName());
        copy.setJobType(currentJob.getJobType());
        copy.setCurrentExecutionId(currentJob.getCurrentExecutionId());
        copy.setClusterId(currentJob.getClusterId());
        copy.setSubmitType(currentJob.getSubmitType());
        copy.setExecutionMode(currentJob.getExecutionMode());
        copy.setCreatedBy(currentJob.getCreatedBy());
        copy.setAlertChannelId(currentJob.getAlertChannelId());
        copy.setAlertRule(currentJob.getAlertRule());
        copy.setAlertRecipients(currentJob.getAlertRecipients());
        copy.setStarrocksConnectionId(currentJob.getStarrocksConnectionId());
        copy.setDataSourceConnectionId(currentJob.getDataSourceConnectionId());
        copy.setDatabaseSqlStatementType(currentJob.getDatabaseSqlStatementType());
        copy.setServerConnectionId(currentJob.getServerConnectionId());
        return copy;
    }

    private static Set<String> rules(Job job) {
        String alertRule = StringUtils.hasText(job.getAlertRule()) ? job.getAlertRule() : JobStatus.FAILED.value();
        return Arrays.stream(alertRule.split(","))
                .map(JobAlertService::normalize)
                .filter(StringUtils::hasText)
                .collect(Collectors.toSet());
    }

    private static boolean isAlertStatus(String status) {
        return JobStatus.FAILED.is(status)
                || JobStatus.CANCELED.is(status)
                || JobStatus.FINISHED.is(status);
    }

    private static String eventName(String status) {
        if (JobStatus.FAILED.is(status)) {
            return "运行失败告警";
        }
        if (JobStatus.CANCELED.is(status)) {
            return "作业取消通知";
        }
        if (JobStatus.FINISHED.is(status)) {
            return "运行完成通知";
        }
        return "状态变更通知";
    }

    private String buildContent(
            Job job,
            JobExecution execution,
            String previousStatus,
            String currentStatus,
            String flinkJobId,
            String errorLog,
            String actorName) {
        if ("DB_SQL".equalsIgnoreCase(job.getJobType())) {
            String outputLabel = JobStatus.FINISHED.is(currentStatus)
                    ? ("QUERY".equalsIgnoreCase(job.getDatabaseSqlStatementType()) ? "查询结果" : "执行结果")
                    : JobStatus.CANCELED.is(currentStatus) ? "取消原因"
                    : "错误信息";
            String output = StringUtils.hasText(errorLog)
                    ? "\n" + outputLabel + ":\n  • "
                            + String.join("\n  • ", abbreviate(errorLog.trim(), 1200).lines().toList())
                    : "";
            return String.format(
                    "作业名称: %s\n作业 ID: %d\n作业类型: DB SQL\n%s连接 ID: %s\nSQL 类型: %s\n操作人: %s\n原状态: %s\n新状态: %s\n开始时间: %s\n结束时间: %s\n运行耗时: %s%s",
                    job.getJobName(), job.getId(),
                    job.getDataSourceConnectionId() == null ? "StarRocks " : "数据源",
                    job.getDataSourceConnectionId() == null ? Objects.toString(job.getStarrocksConnectionId(), "未知")
                            : job.getDataSourceConnectionId(),
                    databaseSqlStatementTypeName(job.getDatabaseSqlStatementType()), actorName,
                    StringUtils.hasText(previousStatus) ? previousStatus : "未知", currentStatus,
                    formatTime(execution == null ? null : execution.getStartTime()),
                    formatTime(execution == null ? null : execution.getEndTime()),
                    formatDuration(execution), output);
        }
        if ("SHELL".equalsIgnoreCase(job.getJobType())) {
            String content = String.format(
                    "作业名称: %s\n作业 ID: %d\n作业类型: Shell\n目标服务器 ID: %s\n执行模式: 远程 Shell\n提交方式: SSH\n操作人: %s\n原状态: %s\n新状态: %s\n开始时间: %s\n结束时间: %s\n运行耗时: %s",
                    job.getJobName(), job.getId(),
                    job.getServerConnectionId() == null ? "未知" : job.getServerConnectionId(),
                    actorName,
                    StringUtils.hasText(previousStatus) ? previousStatus : "未知", currentStatus,
                    formatTime(execution == null ? null : execution.getStartTime()),
                    formatTime(execution == null ? null : execution.getEndTime()),
                    formatDuration(execution));
            if (StringUtils.hasText(errorLog)) {
                String outputLabel = JobStatus.FINISHED.is(currentStatus)
                        ? "巡检结果" : JobStatus.CANCELED.is(currentStatus) ? "取消原因" : "错误信息";
                String output = String.join("\n  • ", abbreviate(errorLog.trim(), 1200).lines().toList());
                content += "\n" + outputLabel + ":\n  • " + output;
            }
            return content;
        }
        FlinkCluster runtime = resolveRuntime(job);
        String content = String.format(
                "作业名称: %s\n" +
                "作业 ID: %d\n" +
                "Flink Job ID: %s\n" +
                "Flink 运行时: %s\n" +
                "部署模式: %s\n" +
                "提交方式: %s\n" +
                "操作人: %s\n" +
                "原状态: %s\n" +
                "新状态: %s\n" +
                "开始时间: %s\n" +
                "结束时间: %s\n" +
                "运行耗时: %s",
                job.getJobName(),
                job.getId(),
                StringUtils.hasText(flinkJobId) ? flinkJobId : "未知",
                runtimeName(job, runtime),
                deploymentModeName(job, runtime),
                submitTypeName(job.getSubmitType()),
                actorName,
                StringUtils.hasText(previousStatus) ? previousStatus : "未知",
                currentStatus,
                formatTime(execution == null ? null : execution.getStartTime()),
                formatTime(execution == null ? null : execution.getEndTime()),
                formatDuration(execution)
        );
        if (StringUtils.hasText(errorLog)) {
            content += "\n" + (JobStatus.CANCELED.is(currentStatus) ? "取消原因" : "错误信息")
                    + ": " + abbreviate(errorLog.trim(), 1200);
        }
        return content;
    }

    private static String databaseSqlStatementTypeName(String mode) {
        if ("QUERY".equalsIgnoreCase(mode)) return "查询";
        if ("COMMAND".equalsIgnoreCase(mode)) return "数据变更";
        if ("PROCEDURE".equalsIgnoreCase(mode)) return "存储过程调用";
        return StringUtils.hasText(mode) ? mode : "未知";
    }

    private FlinkCluster resolveRuntime(Job job) {
        if (job == null || job.getClusterId() == null) {
            return null;
        }
        try {
            return flinkClusterService.getById(job.getClusterId());
        } catch (Exception e) {
            log.warn("[JobAlertService] failed to resolve runtime: clusterId={}, error={}",
                    job.getClusterId(), e.getMessage());
            return null;
        }
    }

    private static String runtimeName(Job job, FlinkCluster cluster) {
        if (job == null || job.getClusterId() == null) {
            return "未绑定";
        }
        if (cluster == null) {
            return "运行时 #" + job.getClusterId();
        }
        String name = StringUtils.hasText(cluster.getClusterName()) ? cluster.getClusterName() : "运行时 #" + job.getClusterId();
        return StringUtils.hasText(cluster.getFlinkVersion())
                ? name + " (" + cluster.getFlinkVersion() + ")"
                : name;
    }

    private static String deploymentModeName(Job job, FlinkCluster cluster) {
        if (job == null) {
            return "未知";
        }
        String clusterMode = clusterModeName(cluster);
        if (StringUtils.hasText(clusterMode)) {
            return clusterMode;
        }
        return executionModeName(job.getExecutionMode());
    }

    private static String clusterModeName(FlinkCluster cluster) {
        if (cluster == null) {
            return null;
        }
        String clusterType = normalize(cluster.getClusterType()).toLowerCase(Locale.ROOT);
        String deploymentMode = normalize(cluster.getDeploymentMode()).toLowerCase(Locale.ROOT);
        if ("kubernetes".equals(clusterType) && "session".equals(deploymentMode)) {
            return "Kubernetes Session";
        }
        if ("kubernetes".equals(clusterType) && "application".equals(deploymentMode)) {
            return "K8s Application";
        }
        if ("standalone".equals(clusterType) && "session".equals(deploymentMode)) {
            return "Standalone Session";
        }
        if (StringUtils.hasText(cluster.getClusterType()) || StringUtils.hasText(cluster.getDeploymentMode())) {
            return String.join(" / ",
                    Arrays.stream(new String[]{cluster.getClusterType(), cluster.getDeploymentMode()})
                            .filter(StringUtils::hasText)
                            .toList());
        }
        return null;
    }

    private static String executionModeName(String executionMode) {
        if ("k8s-session".equalsIgnoreCase(executionMode)) return "K8s Session";
        if ("k8s-application".equalsIgnoreCase(executionMode)) {
            return "K8s Application";
        }
        if ("standalone".equalsIgnoreCase(executionMode)) {
            return "Standalone";
        }
        return StringUtils.hasText(executionMode) ? executionMode : "未知";
    }

    private static String submitTypeName(String submitType) {
        if ("SQL_GATEWAY".equalsIgnoreCase(submitType)) {
            return "SQL Gateway";
        }
        if ("K8S_APPLICATION".equalsIgnoreCase(submitType)) {
            return "K8s Operator";
        }
        if ("REST".equalsIgnoreCase(submitType)) {
            return "REST";
        }
        if ("RUNNER".equalsIgnoreCase(submitType)) {
            return "Runner";
        }
        return StringUtils.hasText(submitType) ? submitType : "未配置";
    }

    private Long resolveActorUserId(Job job, JobExecution execution, Long operatorUserId) {
        if (operatorUserId != null) {
            return operatorUserId;
        }
        if (execution != null && execution.getCreatedBy() != null) {
            return execution.getCreatedBy();
        }
        return job == null ? null : job.getCreatedBy();
    }

    private String resolveActorName(Job job, JobExecution execution, Long operatorUserId) {
        if (operatorUserId != null) {
            return actorName(operatorUserId);
        }
        if (execution != null && execution.getId() != null) {
            JobExecution runtimeReference = jobExecutionService.getRuntimeReferenceById(execution.getId());
            if (runtimeReference != null && StringUtils.hasText(runtimeReference.getSubmitPayload())) {
                try {
                    JsonNode payload = objectMapper.readTree(runtimeReference.getSubmitPayload());
                    if ("SCHEDULE".equalsIgnoreCase(payload.path("triggerType").asText())) {
                        return SCHEDULE_ACTOR_NAME;
                    }
                } catch (Exception ignored) {
                    // Older executions or malformed legacy payloads fall back to their stored user.
                }
            }
        }
        return actorName(resolveActorUserId(job, execution, operatorUserId));
    }

    private String formatTime(LocalDateTime time) {
        return alertTimeFormatter.format(time);
    }

    private static String formatDuration(JobExecution execution) {
        if (execution == null) {
            return "-";
        }
        Long durationMs = execution.getDuration();
        if (durationMs != null && durationMs >= 0) {
            return formatDurationSeconds(durationMs / 1000);
        }
        LocalDateTime startTime = execution.getStartTime();
        LocalDateTime endTime = execution.getEndTime();
        if (startTime == null || endTime == null || endTime.isBefore(startTime)) {
            return "-";
        }
        return formatDurationSeconds(Duration.between(startTime, endTime).getSeconds());
    }

    private static String formatDurationSeconds(long seconds) {
        if (seconds < 60) {
            return seconds + " 秒";
        }
        long minutes = seconds / 60;
        long remainingSeconds = seconds % 60;
        return remainingSeconds == 0 ? minutes + " 分钟" : minutes + " 分 " + remainingSeconds + " 秒";
    }

    private String actorName(Long userId) {
        if (userId == null) {
            return "未知";
        }
        User user = userService.getById(userId);
        if (user == null) {
            return "用户 #" + userId;
        }
        if (StringUtils.hasText(user.getNickname())) {
            return user.getNickname();
        }
        if (StringUtils.hasText(user.getUsername())) {
            return user.getUsername();
        }
        return "用户 #" + userId;
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
    }

    private static String abbreviate(String value, int maxLength) {
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }
}
