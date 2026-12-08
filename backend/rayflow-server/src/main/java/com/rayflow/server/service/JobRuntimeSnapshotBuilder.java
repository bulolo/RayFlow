package com.rayflow.server.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.enums.PublishStatus;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class JobRuntimeSnapshotBuilder {

    private static final DateTimeFormatter RUNTIME_TIMESTAMP_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    private final VariableService variableService;
    private final FlinkJarResourceService flinkJarResourceService;
    private final JobDependencyValidator dependencyValidator;
    private final TenantService tenantService;
    private final ObjectMapper objectMapper;

    public String buildSubmitPayload(Job job, FlinkCluster cluster, JobVersion version) {
        return buildSubmitPayload(job, cluster, version, null);
    }

    public String buildSubmitPayload(Job job, FlinkCluster cluster, JobVersion version, String paimonStartupOverrides) {
        return buildSubmitPayload(job, cluster, version, paimonStartupOverrides, null);
    }

    public String buildSubmitPayload(
            Job job,
            FlinkCluster cluster,
            JobVersion version,
            String paimonStartupOverrides,
            String triggerType) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("submitter", job.getSubmitType());
        payload.put("jobId", job.getId());
        payload.put("jobName", job.getJobName());
        payload.put("jobType", job.getJobType());
        payload.put("runtimeMode", job.getRuntimeMode());
        payload.put("executionMode", job.getExecutionMode());
        payload.put("alertChannelId", job.getAlertChannelId());
        payload.put("alertRule", job.getAlertRule());
        payload.put("alertRecipients", job.getAlertRecipients());
        payload.put("clusterId", job.getClusterId());
        payload.put("clusterName", cluster.getClusterName());
        payload.put("clusterAddress", cluster.getAddress());
        payload.put("gatewayAddress", cluster.getGatewayAddress());
        payload.put("jarBaseline", cluster.getJarBaseline());
        payload.put("kubernetesNamespace", cluster.getNamespaceName());
        payload.put("kubernetesServiceAccount", cluster.getServiceAccount());
        payload.put("kubernetesImage", cluster.getImage());
        payload.put("kubernetesServiceExposureType", cluster.getServiceExposureType());
        payload.put("versionId", version == null ? null : version.getId());
        payload.put("versionName", version == null ? "草稿" : version.getVersionName());
        if (StringUtils.hasText(triggerType)) {
            payload.put("triggerType", triggerType.trim().toUpperCase(Locale.ROOT));
        }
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
        payload.put("resolvedDependencyJars", resolveDependencyJars(job, cluster));
        payload.put("applicationImage", job.getApplicationImage());
        payload.put("sql", "SQL".equalsIgnoreCase(job.getJobType()) ? job.getContent() : null);
        try {
            if (StringUtils.hasText(paimonStartupOverrides)) {
                payload.put("paimonStartupOverrides", objectMapper.readValue(
                        paimonStartupOverrides, new TypeReference<List<Map<String, Object>>>() {}));
            }
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(payload);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业提交参数快照序列化失败");
        }
    }

    private List<String> resolveDependencyJars(Job job, FlinkCluster cluster) {
        if ("standalone".equalsIgnoreCase(job.getExecutionMode()) || "k8s-session".equalsIgnoreCase(job.getExecutionMode())) {
            return dependencyValidator.validateStandaloneJobResources(job, cluster).stream()
                    .map(FlinkJarResource::getStorageUri)
                    .toList();
        }
        return flinkJarResourceService.resolveActiveStorageUrisForTenant(job.getDependencyRefs(), job.getTenantId());
    }

    public Job copyJobForRuntime(Job source, Map<String, String> variableOverrides) {
        Job runtime = new Job();
        runtime.setId(source.getId());
        runtime.setJobName(source.getJobName());
        runtime.setJobGroup(source.getJobGroup());
        runtime.setJobType(source.getJobType());
        runtime.setRuntimeMode(normalizeRuntimeMode(source));
        runtime.setSubmitType(source.getSubmitType());
        runtime.setExecutionMode(source.getExecutionMode());
        runtime.setClusterId(source.getClusterId());
        runtime.setServerConnectionId(source.getServerConnectionId());
        runtime.setStarrocksConnectionId(source.getStarrocksConnectionId());
        runtime.setDataSourceConnectionId(source.getDataSourceConnectionId());
        runtime.setDatabaseSqlStatementType(source.getDatabaseSqlStatementType());
        runtime.setDatabaseSqlResultAssertions(source.getDatabaseSqlResultAssertions());
        runtime.setDatabaseSqlAssertionLogic(source.getDatabaseSqlAssertionLogic());
        runtime.setAlertChannelId(source.getAlertChannelId());
        runtime.setAlertRule(source.getAlertRule());
        runtime.setAlertRecipients(source.getAlertRecipients());
        runtime.setFlinkJobId(source.getFlinkJobId());
        runtime.setK8sDeploymentName(source.getK8sDeploymentName());
        runtime.setCurrentExecutionId(source.getCurrentExecutionId());
        runtime.setStatus(source.getStatus());
        runtime.setPublishStatus(source.getPublishStatus());
        runtime.setContent(("SQL".equalsIgnoreCase(source.getJobType())
                || "DB_SQL".equalsIgnoreCase(source.getJobType()))
                ? variableService.renderSql(source.getContent(), source.getTenantId(), variableOverrides)
                : source.getContent());
        runtime.setShellWorkingDirectory(source.getShellWorkingDirectory());
        runtime.setMainClass(source.getMainClass());
        runtime.setArgs(variableService.renderText(source.getArgs(), source.getTenantId(), variableOverrides, false));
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
        if ("SQL".equalsIgnoreCase(runtime.getJobType())) {
            runtime.setContent(JobDefinitionPolicy.applySqlRuntimeMode(
                    runtime.getContent(), runtime.getRuntimeMode()));
        }
        return runtime;
    }

    public void applyRuntimePlaceholders(Job runtimeJob) {
        if (runtimeJob == null) {
            return;
        }
        runtimeJob.setArgs(renderRuntimePlaceholders(runtimeJob.getArgs(), runtimeJob));
    }

    public void prepareK8sApplicationRuntimeJob(Job runtimeJob, FlinkCluster cluster, JobVersion version) {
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
        runtimeJob.setApplicationImage(JobVersionService.immutableImageReference(
                version.getImageUri(), version.getImageDigest()));
        if ("JAR".equalsIgnoreCase(runtimeJob.getJobType())) {
            runtimeJob.setJarUri(FlinkJobImagePublisher.JOB_JAR_URI);
        } else if (!StringUtils.hasText(runtimeJob.getJarUri())) {
            runtimeJob.setJarUri(FlinkJobImagePublisher.SQL_RUNNER_JAR_URI);
        }
        if ("SQL".equalsIgnoreCase(runtimeJob.getJobType()) && !StringUtils.hasText(runtimeJob.getMainClass())) {
            runtimeJob.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        }
        if ("SQL".equalsIgnoreCase(runtimeJob.getJobType())) {
            runtimeJob.setArgs(JobVersionService.buildK8sSqlRunnerArgs(runtimeJob));
        }
    }

    private static String normalizeRuntimeMode(Job job) {
        String value = job.getRuntimeMode();
        if ("BATCH".equalsIgnoreCase(value)) {
            return "BATCH";
        }
        return "STREAMING";
    }

    private String renderRuntimePlaceholders(String value, Job job) {
        if (!StringUtils.hasText(value)) {
            return value;
        }
        String timestamp = OffsetDateTime.now(ZoneOffset.UTC).format(RUNTIME_TIMESTAMP_FORMATTER);
        String tenantSlug = resolveTenantSlug(job.getTenantId());
        String jobName = resolveJobName(job);
        return value
                .replace("${jobId}", job.getId() == null ? "" : String.valueOf(job.getId()))
                .replace("${jobName}", jobName)
                .replace("${executionId}", job.getCurrentExecutionId() == null ? "" : String.valueOf(job.getCurrentExecutionId()))
                .replace("${tenantSlug}", tenantSlug)
                .replace("${timestamp}", timestamp);
    }

    private static String resolveJobName(Job job) {
        if (StringUtils.hasText(job.getJobName())) {
            return sanitizePathPart(job.getJobName());
        }
        return job.getId() == null ? "" : String.valueOf(job.getId());
    }

    private String resolveTenantSlug(Long tenantId) {
        if (tenantId == null) {
            return "";
        }
        Tenant tenant = tenantService.getById(tenantId);
        if (tenant == null || !StringUtils.hasText(tenant.getTenantSlug())) {
            return String.valueOf(tenantId);
        }
        return sanitizePathPart(tenant.getTenantSlug());
    }

    private static String sanitizePathPart(String value) {
        return value.trim().replaceAll("[^A-Za-z0-9._-]", "-");
    }

}
