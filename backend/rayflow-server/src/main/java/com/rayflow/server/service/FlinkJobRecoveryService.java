package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobRecoveryService {

    private final JobMapper jobMapper;
    private final JobRuntimeStateStore runtimeState;
    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final JobExecutionService jobExecutionService;
    private final JobStatusSyncService jobStatusSyncService;
    private final JobVersionService jobVersionService;
    private final RayflowFlinkProperties flinkProperties;

    @Transactional(noRollbackFor = BusinessException.class)
    public Job recoverRuntimeJob(Long id, String requestedFlinkJobId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = runtimeState.requireForUpdate(id, tenantId);
        JobExecution currentExecution = jobExecutionService.getCurrentRuntimeReference(job);
        Long runtimeClusterId = currentExecution == null ? job.getClusterId()
                : jobExecutionService.resolveRuntimeClusterId(currentExecution, job.getClusterId());
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeClusterId, tenantId);
        if (FlinkK8sMode.isSession(cluster)) {
            return recoverSessionRuntimeJob(job, currentExecution, cluster, requestedFlinkJobId, tenantId, operatorId);
        }
        if (!FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前只支持恢复 Kubernetes Application 作业的运行实例");
        }

        if (StringUtils.hasText(job.getK8sDeploymentName()) && JobStatus.isActive(job.getStatus())) {
            return jobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }

        K8sOperatorApplicationSubmitter.OperatorDeployment deployment =
                k8sOperatorApplicationSubmitter.findActiveDeploymentForJob(cluster, job.getId());
        if (deployment == null || !StringUtils.hasText(deployment.name())) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到可关联的运行中 FlinkDeployment");
        }

        JobExecution execution = findReusableRuntimeExecution(job, deployment.name());
        if (execution == null) {
            JobVersion version = latestVersionOrNull(job);
            execution = jobExecutionService.createSubmitting(
                    job.getId(),
                    version == null ? null : version.getId(),
                    version == null ? null : version.getVersionName(),
                    tenantId,
                    operatorId,
                    cluster.getId()
            );
        }
        jobExecutionService.markRunning(execution, deployment.runtimeJobId(), deployment.name());
        jobExecutionService.syncK8sStatus(
                execution.getId(),
                deployment.status(),
                deployment.errorLog(),
                cluster.getId(),
                deployment.statusSnapshot());

        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(deployment.runtimeJobId());
        job.setK8sDeploymentName(deployment.name());
        job.setStatus(deployment.status());
        runtimeState.persistTrackingState(job, false);
        log.info("Recovered K8s runtime job: jobId={}, executionId={}, deployment={}, status={}",
                job.getId(), execution.getId(), deployment.name(), deployment.status());
        return jobMapper.selectById(job.getId());
    }

    private Job recoverSessionRuntimeJob(Job job, JobExecution currentExecution, FlinkCluster cluster,
                                         String requestedFlinkJobId, Long tenantId, Long operatorId) {
        if (!StringUtils.hasText(requestedFlinkJobId)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Session 恢复必须提供 Flink Job ID");
        }
        String flinkJobId = requestedFlinkJobId.trim();
        if (!flinkJobId.matches("[0-9a-fA-F-]{16,128}")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job ID 格式无效");
        }
        JobExecution alreadyBound = jobExecutionService.findActiveByFlinkJobId(flinkJobId, tenantId);
        if (alreadyBound != null && !job.getId().equals(alreadyBound.getJobId())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该 Flink Job 已绑定其他 RayFlow 作业，拒绝接管");
        }
        Map<String, Object> detail;
        try {
            detail = new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).getJobDetail(flinkJobId);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "无法从 Session REST 查询 Flink Job: " + e.getMessage());
        }
        String remoteName = detail == null || detail.get("name") == null ? null : String.valueOf(detail.get("name"));
        if (!job.getJobName().equals(remoteName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job 名称与 RayFlow 作业不匹配，拒绝绑定");
        }
        String state = detail.get("state") == null ? null : JobStatus.normalizeRuntimeState(String.valueOf(detail.get("state")));
        if (!StringUtils.hasText(state)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job 状态为空，无法恢复");
        if (currentExecution == null) {
            JobVersion version = latestVersionOrNull(job);
            currentExecution = jobExecutionService.createSubmitting(job.getId(), version == null ? null : version.getId(),
                    version == null ? null : version.getVersionName(), tenantId, operatorId, cluster.getId());
        }
        jobExecutionService.markRunning(currentExecution, flinkJobId);
        jobExecutionService.syncStatus(currentExecution.getId(), state, null);
        job.setCurrentExecutionId(currentExecution.getId());
        job.setFlinkJobId(flinkJobId);
        job.setK8sDeploymentName(null);
        job.setStatus(state);
        runtimeState.persistTrackingState(job, false);
        log.info("Recovered K8s Session runtime job: jobId={}, executionId={}, flinkJobId={}, status={}", job.getId(), currentExecution.getId(), flinkJobId, state);
        return jobMapper.selectById(job.getId());
    }

    private JobExecution findReusableRuntimeExecution(Job job, String deploymentName) {
        return jobExecutionService.listSummaryByJob(job.getId(), job.getTenantId(), 20)
                .stream()
                .filter(execution -> deploymentName.equals(execution.getK8sDeploymentName()))
                .filter(execution -> FlinkExecutionStatus.isActive(execution.getStatus()))
                .findFirst()
                .orElse(null);
    }

    private JobVersion latestVersionOrNull(Job job) {
        try {
            return jobVersionService.latestVersionRequired(job.getId(), job.getTenantId());
        } catch (BusinessException e) {
            return null;
        }
    }
}
