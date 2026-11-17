package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.response.scheduler.SchedulerSqlValidationTargetResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowSqlValidationService {

    private static final String STATUS_PENDING = "PENDING";
    private static final String STATUS_FAIL = "FAIL";
    private static final String STATUS_SKIPPED = "SKIPPED";

    private final TenantAccessService tenantAccessService;
    private final JobService jobService;
    private final JobVersionService jobVersionService;
    private final FlinkClusterService flinkClusterService;

    public List<SchedulerSqlValidationTargetResponse> prepare(List<Long> jobIds) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<SchedulerSqlValidationTargetResponse> targets = new ArrayList<>();
        for (Long jobId : new LinkedHashSet<>(jobIds)) {
            if (jobId == null) {
                continue;
            }
            targets.add(prepareJob(jobId, tenantId));
        }
        return targets;
    }

    private SchedulerSqlValidationTargetResponse prepareJob(Long jobId, Long tenantId) {
        try {
            Job currentJob = jobService.getRequiredForTenant(jobId, tenantId);
            JobVersion version = jobVersionService.latestVersionRequired(jobId, tenantId);
            Job publishedJob = jobVersionService.readSnapshot(version, currentJob);
            if (!"SQL".equalsIgnoreCase(publishedJob.getJobType())) {
                return target(jobId, publishedJob, version, STATUS_SKIPPED, "最新发布版本不是 Flink SQL 作业。", null, null);
            }
            if (publishedJob.getClusterId() == null || !StringUtils.hasText(publishedJob.getContent())) {
                return target(jobId, publishedJob, version, STATUS_FAIL, "发布版本缺少 Flink 运行时或 SQL 内容。", null, null);
            }

            FlinkCluster requestedRuntime = flinkClusterService.getRequiredForTenant(publishedJob.getClusterId(), tenantId);
            FlinkCluster validationRuntime = requestedRuntime;
            String message = "使用该 Flink Runtime 的 SQL Gateway 校验。";
            if (!hasGateway(requestedRuntime)) {
                if (!FlinkK8sMode.isApplication(requestedRuntime)) {
                    return target(jobId, publishedJob, version, STATUS_FAIL,
                            "该 Flink Runtime 未配置 SQL Gateway，无法执行 SQL 校验。", requestedRuntime.getClusterName(), null);
                }
                validationRuntime = flinkClusterService.getRequiredGlobalByName(BuiltinResourceNames.FLINK_RUNTIME);
                if (!hasGateway(validationRuntime)) {
                    return target(jobId, publishedJob, version, STATUS_FAIL,
                            "K8s Application 运行时未配置 SQL Gateway，且 RayFlow 全局运行时「内置」也未配置 SQL Gateway。",
                            validationRuntime.getClusterName(), null);
                }
                message = "K8s Application 运行时没有 SQL Gateway；校验将回退到 RayFlow 全局运行时「内置」。";
            }
            return target(jobId, publishedJob, version, STATUS_PENDING, message,
                    validationRuntime.getClusterName(), publishedJob.getClusterId());
        } catch (BusinessException e) {
            log.debug("Unable to prepare workflow SQL validation target: jobId={}, message={}", jobId, e.getMessage());
            return SchedulerSqlValidationTargetResponse.builder()
                    .jobId(jobId)
                    .status(STATUS_SKIPPED)
                    .message("无法读取作业的已发布版本，请确认作业仍存在且已发布。")
                    .build();
        } catch (Exception e) {
            log.warn("Unable to prepare workflow SQL validation target: jobId={}, error={}", jobId, e.getMessage());
            return SchedulerSqlValidationTargetResponse.builder()
                    .jobId(jobId)
                    .status(STATUS_FAIL)
                    .message("读取作业发布版本或 Flink Runtime 配置失败。")
                    .build();
        }
    }

    private SchedulerSqlValidationTargetResponse target(
            Long jobId,
            Job publishedJob,
            JobVersion version,
            String status,
            String message,
            String runtimeName,
            Long requestedClusterId) {
        return SchedulerSqlValidationTargetResponse.builder()
                .jobId(jobId)
                .jobName(publishedJob.getJobName())
                .versionName(version.getVersionName())
                .status(status)
                .message(message)
                .clusterId(requestedClusterId == null ? publishedJob.getClusterId() : requestedClusterId)
                .runtimeName(runtimeName)
                .runtimeMode(publishedJob.getRuntimeMode())
                .sql(STATUS_PENDING.equals(status) ? publishedJob.getContent() : null)
                .build();
    }

    private boolean hasGateway(FlinkCluster runtime) {
        return runtime != null && StringUtils.hasText(runtime.getGatewayAddress());
    }
}
