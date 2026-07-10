package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.RestFlinkJobSubmitter;
import com.rayflow.server.service.submit.SqlGatewayFlinkJobSubmitter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobRuntimeService {

    private final FlinkJobMapper flinkJobMapper;
    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final RestFlinkJobSubmitter restFlinkJobSubmitter;
    private final SqlGatewayFlinkJobSubmitter sqlGatewayFlinkJobSubmitter;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final VariableService variableService;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final FlinkJobStatusSyncService flinkJobStatusSyncService;
    private final FlinkJobVersionService flinkJobVersionService;
    private final SystemDefaultsService systemDefaultsService;
    private final FlinkJarResourceService flinkJarResourceService;
    private final ObjectMapper objectMapper;
    private final RayflowFlinkProperties flinkProperties;

    @Transactional
    public FlinkJob startJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJob job = getRequiredForTenantForUpdate(id, tenantId);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        FlinkJobVersion version = flinkJobVersionService.latestVersionRequired(job.getId(), job.getTenantId());
        return startJob(job, tenantId, version);
    }

    @Transactional
    public FlinkJob startJobForTenant(Long id, Long tenantId) {
        FlinkJob job = getRequiredForTenantForUpdate(id, tenantId);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        FlinkJobVersion version = flinkJobVersionService.latestVersionRequired(job.getId(), tenantId);
        return startJob(job, tenantId, version);
    }

    @Transactional
    public FlinkJob debugJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJob job = getRequiredForTenantForUpdate(id, tenantId);
        return startJob(job, tenantId, null);
    }

    public void cancelJob(Long id) {
        FlinkJob job = getRequired(id);
        cancelJob(job, tenantAccessService.requireCurrentTenantId());
    }

    public void cancelJobForTenant(Long id, Long tenantId) {
        FlinkJob job = getRequiredForTenant(id, tenantId);
        cancelJob(job, tenantId);
    }

    private FlinkJob startJob(FlinkJob job, Long tenantId, FlinkJobVersion version) {
        if (FlinkJobStatus.RUNNING.value().equals(job.getStatus())) {
            job = flinkJobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }
        if (FlinkJobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "作业当前状态为 " + job.getStatus() + "，请先取消现有运行实例后再启动");
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(job.getClusterId(), tenantId);
        flinkClusterService.ensureSupportedFlink2Cluster(cluster);
        FlinkJob runtimeJob = version == null ? copyJobForRuntime(job) : copyJobForRuntime(flinkJobVersionService.readSnapshot(version, job));
        FlinkJobService.normalizeJobDefinition(runtimeJob);
        FlinkJobService.validateRuntimeCompatibility(runtimeJob, cluster);
        boolean k8sApplication = FlinkK8sMode.isApplication(runtimeJob);
        if (k8sApplication) {
            prepareK8sApplicationRuntimeJob(runtimeJob, cluster, version);
        }
        FlinkJobExecution execution = flinkJobExecutionService.createSubmitting(
                job.getId(),
                version == null ? null : version.getId(),
                version == null ? null : version.getVersionName(),
                tenantId,
                job.getCreatedBy()
        );
        runtimeJob.setCurrentExecutionId(execution.getId());
        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(null);
        job.setStatus(FlinkJobStatus.SUBMITTING.value());
        updateJobRuntimeState(job, true);
        List<FlinkJobExecution> prunedExecutions = flinkJobExecutionService.listPrunableByJob(
                job.getId(), tenantId, systemDefaultsService.jobExecutionRetention(tenantId));
        prunedExecutions.forEach(pruned -> {
            if (cleanupPrunedK8sExecution(pruned, tenantId)) {
                flinkJobExecutionService.removeById(pruned.getId());
            }
        });
        flinkJobExecutionService.attachSubmitPayload(execution, buildSubmitPayload(runtimeJob, cluster, version));

        try {
            String flinkJobId;
            if (k8sApplication) {
                flinkJobId = k8sOperatorApplicationSubmitter.submit(runtimeJob, cluster);
            } else if ("SQL_GATEWAY".equalsIgnoreCase(runtimeJob.getSubmitType())) {
                flinkJobId = sqlGatewayFlinkJobSubmitter.submit(runtimeJob, cluster);
            } else {
                flinkJobId = restFlinkJobSubmitter.submit(runtimeJob, cluster);
            }
            job.setFlinkJobId(flinkJobId);
            job.setStatus(FlinkJobStatus.RUNNING.value());
            flinkJobExecutionService.markRunning(execution, flinkJobId);
        } catch (BusinessException e) {
            job.setStatus(FlinkJobStatus.FAILED.value());
            job.setFlinkJobId(null);
            flinkJobExecutionService.markFailed(execution, FlinkErrorParser.formatFull(e));
            updateJobRuntimeState(job, true);
            throw e;
        } catch (Exception e) {
            log.error("Failed to start job: {}", e.getMessage());
            job.setStatus(FlinkJobStatus.FAILED.value());
            job.setFlinkJobId(null);
            flinkJobExecutionService.markFailed(execution, FlinkErrorParser.formatFull(e));
            updateJobRuntimeState(job, true);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "启动作业失败: " + FlinkErrorParser.parse(e));
        }

        updateJobRuntimeState(job, false);
        log.info("Job started successfully: id={}, name={}, flinkJobId={}, status={}",
                job.getId(), job.getJobName(), job.getFlinkJobId(), job.getStatus());
        return job;
    }

    private void cancelJob(FlinkJob job, Long tenantId) {
        if (!StringUtils.hasText(job.getFlinkJobId())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job ID 为空，无法取消运行作业");
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(job.getClusterId(), tenantId);

        try {
            if (FlinkK8sMode.isApplication(cluster) || FlinkK8sMode.isApplication(job)) {
                k8sOperatorApplicationSubmitter.cancel(cluster, job.getFlinkJobId());
            } else {
                new FlinkRestClient(
                        cluster.getAddress(),
                        flinkProperties.restConnectTimeoutMs(),
                        flinkProperties.restReadTimeoutMs()).cancelJob(job.getFlinkJobId());
            }
        } catch (Exception e) {
            log.error("Failed to cancel Flink physical job for flinkJobId={}: {}", job.getFlinkJobId(), e.getMessage());
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "远程 Flink 任务停止失败: " + e.getMessage());
        }

        String canceledFlinkJobId = job.getFlinkJobId();
        job.setStatus(FlinkJobStatus.CANCELED.value());
        job.setFlinkJobId(null);
        flinkJobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        log.info("Job canceled: id={}, flinkJobId={}", job.getId(), canceledFlinkJobId);
    }

    private FlinkJob getRequired(Long id) {
        FlinkJob job = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private FlinkJob getRequiredForTenant(Long id, Long tenantId) {
        FlinkJob job = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private FlinkJob getRequiredForTenantForUpdate(Long id, Long tenantId) {
        FlinkJob job = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .last("LIMIT 1 FOR UPDATE"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private String buildSubmitPayload(FlinkJob job, FlinkCluster cluster, FlinkJobVersion version) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("submitter", job.getSubmitType());
        payload.put("jobId", job.getId());
        payload.put("jobName", job.getJobName());
        payload.put("jobType", job.getJobType());
        payload.put("runtimeMode", job.getRuntimeMode());
        payload.put("executionMode", job.getExecutionMode());
        payload.put("clusterId", job.getClusterId());
        payload.put("clusterName", cluster.getClusterName());
        payload.put("clusterAddress", cluster.getAddress());
        payload.put("gatewayAddress", cluster.getGatewayAddress());
        payload.put("kubernetesNamespace", cluster.getNamespaceName());
        payload.put("kubernetesServiceAccount", cluster.getServiceAccount());
        payload.put("kubernetesImage", cluster.getImage());
        payload.put("kubernetesServiceExposureType", cluster.getServiceExposureType());
        payload.put("versionId", version == null ? null : version.getId());
        payload.put("versionName", version == null ? "草稿" : version.getVersionName());
        payload.put("parallelism", job.getParallelism());
        payload.put("jobManagerMemory", job.getJobManagerMemory());
        payload.put("jobManagerCpu", job.getJobManagerCpu());
        payload.put("taskManagerMemory", job.getTaskManagerMemory());
        payload.put("taskManagerCpu", job.getTaskManagerCpu());
        payload.put("taskSlots", job.getTaskSlots());
        payload.put("savepointPath", job.getSavepointPath());
        payload.put("args", job.getArgs());
        payload.put("flinkConfig", job.getFlinkConfig());
        payload.put("jarUri", job.getJarUri());
        payload.put("mainClass", job.getMainClass());
        payload.put("dependencyRefs", job.getDependencyRefs());
        payload.put("resolvedClasspaths", flinkJarResourceService.resolveActiveStorageUrisForTenant(job.getDependencyRefs(), job.getTenantId()));
        payload.put("applicationImage", job.getApplicationImage());
        payload.put("sql", "SQL".equalsIgnoreCase(job.getJobType()) ? job.getContent() : null);
        try {
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(payload);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业提交参数快照序列化失败");
        }
    }

    private boolean cleanupPrunedK8sExecution(FlinkJobExecution execution, Long tenantId) {
        if (!StringUtils.hasText(execution.getFlinkJobId())) {
            return true;
        }
        Long clusterId = resolveExecutionClusterId(execution, null);
        if (clusterId == null) {
            log.warn("Preserving pruned execution without runtime cluster: executionId={}", execution.getId());
            return false;
        }
        try {
            FlinkCluster executionCluster = flinkClusterService.getRequiredForTenant(clusterId, tenantId);
            if (FlinkK8sMode.isApplication(executionCluster)) {
                k8sOperatorApplicationSubmitter.cancel(executionCluster, execution.getFlinkJobId());
            }
            return true;
        } catch (Exception e) {
            log.warn("Failed to cleanup pruned K8s execution: executionId={}, error={}", execution.getId(), e.getMessage());
            return false;
        }
    }

    private FlinkJob copyJobForRuntime(FlinkJob source) {
        FlinkJob runtime = new FlinkJob();
        runtime.setId(source.getId());
        runtime.setJobName(source.getJobName());
        runtime.setJobGroup(source.getJobGroup());
        runtime.setJobType(source.getJobType());
        runtime.setRuntimeMode(normalizeRuntimeMode(source));
        runtime.setSubmitType(source.getSubmitType());
        runtime.setExecutionMode(source.getExecutionMode());
        runtime.setClusterId(source.getClusterId());
        runtime.setAlertChannelId(source.getAlertChannelId());
        runtime.setAlertRule(source.getAlertRule());
        runtime.setFlinkJobId(source.getFlinkJobId());
        runtime.setCurrentExecutionId(source.getCurrentExecutionId());
        runtime.setStatus(source.getStatus());
        runtime.setPublishStatus(source.getPublishStatus());
        runtime.setContent("SQL".equalsIgnoreCase(source.getJobType())
                ? applySqlRuntimeMode(variableService.renderSql(source.getContent(), source.getTenantId()), runtime.getRuntimeMode())
                : source.getContent());
        runtime.setMainClass(source.getMainClass());
        runtime.setArgs(source.getArgs());
        runtime.setFlinkConfig(source.getFlinkConfig());
        runtime.setParallelism(source.getParallelism());
        runtime.setJobManagerMemory(source.getJobManagerMemory());
        runtime.setJobManagerCpu(source.getJobManagerCpu());
        runtime.setTaskManagerMemory(source.getTaskManagerMemory());
        runtime.setTaskManagerCpu(source.getTaskManagerCpu());
        runtime.setTaskSlots(source.getTaskSlots());
        runtime.setSavepointPath(source.getSavepointPath());
        runtime.setApplicationImage(source.getApplicationImage());
        runtime.setJarUri(source.getJarUri());
        runtime.setDependencyRefs(source.getDependencyRefs());
        runtime.setDescription(source.getDescription());
        runtime.setTenantId(source.getTenantId());
        runtime.setCreatedBy(source.getCreatedBy());
        runtime.setCreatedAt(source.getCreatedAt());
        runtime.setUpdatedAt(source.getUpdatedAt());
        runtime.setDeleted(source.getDeleted());
        return runtime;
    }

    private void prepareK8sApplicationRuntimeJob(FlinkJob runtimeJob, FlinkCluster cluster, FlinkJobVersion version) {
        if (version == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 只能运行发布版本，请先发布并等待镜像构建完成");
        }
        if (!FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 作业必须选择 Kubernetes Application 运行时");
        }
        if (!PublishStatus.PUBLISHED.value().equalsIgnoreCase(version.getImagePublishStatus()) || !StringUtils.hasText(version.getImageUri())) {
            String status = StringUtils.hasText(version.getImagePublishStatus()) ? version.getImagePublishStatus() : "未开始";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 镜像尚未构建完成，当前状态: " + status);
        }
        runtimeJob.setSubmitType("K8S_APPLICATION");
        runtimeJob.setExecutionMode("k8s-application");
        runtimeJob.setApplicationImage(version.getImageUri());
        if ("JAR".equalsIgnoreCase(runtimeJob.getJobType())) {
            runtimeJob.setJarUri(FlinkJobImagePublisher.JOB_JAR_URI);
        } else if (!StringUtils.hasText(runtimeJob.getJarUri())) {
            runtimeJob.setJarUri(FlinkJobImagePublisher.SQL_RUNNER_JAR_URI);
        }
        if ("SQL".equalsIgnoreCase(runtimeJob.getJobType()) && !StringUtils.hasText(runtimeJob.getMainClass())) {
            runtimeJob.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        }
        if ("SQL".equalsIgnoreCase(runtimeJob.getJobType())) {
            runtimeJob.setArgs(FlinkJobVersionService.buildK8sSqlRunnerArgs(runtimeJob));
        }
    }

    private void updateJobRuntimeState(FlinkJob job, boolean clearCurrentFlinkJobId) {
        if (job == null || job.getId() == null) {
            return;
        }
        if (!clearCurrentFlinkJobId) {
            flinkJobMapper.updateById(job);
            return;
        }
        LambdaUpdateWrapper<FlinkJob> update = new LambdaUpdateWrapper<FlinkJob>()
                .eq(FlinkJob::getId, job.getId())
                .set(FlinkJob::getStatus, job.getStatus())
                .set(FlinkJob::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(FlinkJob::getFlinkJobId, null);
        flinkJobMapper.update(null, update);
    }

    private Long resolveExecutionClusterId(FlinkJobExecution execution, Long fallbackClusterId) {
        if (execution == null || !StringUtils.hasText(execution.getSubmitPayload())) {
            return fallbackClusterId;
        }
        try {
            long clusterId = objectMapper.readTree(execution.getSubmitPayload()).path("clusterId").asLong(0);
            return clusterId > 0 ? clusterId : fallbackClusterId;
        } catch (Exception e) {
            log.warn("Failed to read clusterId from execution payload, executionId={}: {}", execution.getId(), e.getMessage());
            return fallbackClusterId;
        }
    }

    private static String normalizeRuntimeMode(FlinkJob job) {
        if (!"SQL".equalsIgnoreCase(job.getJobType())) {
            return null;
        }
        String value = job.getRuntimeMode();
        if ("BATCH".equalsIgnoreCase(value)) {
            return "BATCH";
        }
        return "STREAMING";
    }

    private static String applySqlRuntimeMode(String sql, String runtimeMode) {
        if (sql == null || sql.isBlank()) {
            return sql;
        }
        String normalizedMode = "BATCH".equalsIgnoreCase(runtimeMode) ? "BATCH" : "STREAMING";
        StringBuilder cleaned = new StringBuilder();
        for (String line : sql.replace("\r\n", "\n").split("\n")) {
            String normalizedLine = line.trim().toUpperCase();
            if (normalizedLine.matches("^SET\\s+['\"]?EXECUTION\\.RUNTIME-MODE['\"]?\\s*=.*;?$")) {
                continue;
            }
            cleaned.append(line).append('\n');
        }
        return "SET 'execution.runtime-mode' = '" + normalizedMode + "';\n\n" + cleaned.toString().trim();
    }
}
