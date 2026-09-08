package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.model.response.flink.FlinkJobExecutionResponse;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import com.rayflow.server.model.vo.SortRequestParams;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Flink 作业服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobService extends ServiceImpl<FlinkJobMapper, FlinkJob> {

    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final ProjectAccessService projectAccessService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final FlinkJobStatusSyncService flinkJobStatusSyncService;
    private final FlinkJobVersionMapper flinkJobVersionMapper;
    private final FlinkJobVersionService flinkJobVersionService;
    private final SystemDefaultsService systemDefaultsService;
    private final ImageRegistryConfigService imageRegistryConfigService;
    private final NotificationChannelService notificationChannelService;
    private final UserService userService;
    private final FlinkJobDependencyValidator dependencyValidator;
    private final ServerConnectionService serverConnectionService;
    private final SchedulerWorkflowMapper schedulerWorkflowMapper;
    private final SchedulerWorkflowNodeMapper schedulerWorkflowNodeMapper;
    private final ObjectMapper objectMapper;

    private static final Set<String> JOB_SORT_FIELDS = Set.of("updatedAt", "jobName", "id");

    public IPage<FlinkJob> pageJobs(Page<FlinkJob> page) {
        return pageJobs(page, null, null, null, null, null, null, null, null, null);
    }

    public IPage<FlinkJob> pageJobSummaries(Page<FlinkJob> page, String keyword) {
        String trimmedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        IPage<FlinkJob> result = lambdaQuery()
                .select(FlinkJob::getId, FlinkJob::getJobName, FlinkJob::getJobGroup,
                        FlinkJob::getJobType, FlinkJob::getRuntimeMode, FlinkJob::getSubmitType,
                        FlinkJob::getParallelism, FlinkJob::getClusterId, FlinkJob::getStatus,
                        FlinkJob::getPublishStatus, FlinkJob::getFlinkJobId, FlinkJob::getDescription,
                        FlinkJob::getJobTags, FlinkJob::getCreatedAt, FlinkJob::getUpdatedAt)
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .and(StringUtils.hasText(trimmedKeyword), wrapper -> applyJobKeywordFilter(wrapper, trimmedKeyword))
                .orderByAsc(FlinkJob::getJobName)
                .orderByAsc(FlinkJob::getId)
                .page(page);
        enrichLatestVersionSummary(result.getRecords());
        return result;
    }

    public IPage<FlinkJob> pageJobs(
            Page<FlinkJob> page,
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String k8sStatus,
            String jobType,
            String runtimeMode,
            String sort,
            String order) {
        IPage<FlinkJob> result = buildJobQuery(keyword, jobName, jobTags, status, k8sStatus, jobType, runtimeMode, sort, order)
                .page(page);
        enrichJobList(result.getRecords());
        return result;
    }

    private void enrichJobList(List<FlinkJob> jobs) {
        enrichJobList(jobs, tenantAccessService.requireCurrentTenantId());
    }

    private void enrichJobList(List<FlinkJob> jobs, Long tenantId) {
        enrichCreatorNames(jobs);
        enrichLatestVersionSummary(jobs, tenantId);
        enrichCurrentRunningVersionSummary(jobs, tenantId);
    }

    private void enrichCurrentRunningVersionSummary(List<FlinkJob> jobs, Long tenantId) {
        List<Long> executionIds = jobs.stream()
                .filter(job -> FlinkJobStatus.isActive(job.getStatus()))
                .map(FlinkJob::getCurrentExecutionId)
                .filter(Objects::nonNull)
                .toList();
        if (executionIds.isEmpty()) {
            return;
        }
        Map<Long, FlinkJobExecution> executionById = flinkJobExecutionService
                .listRuntimeVersionReferences(executionIds, tenantId)
                .stream()
                .collect(Collectors.toMap(FlinkJobExecution::getId, Function.identity()));
        jobs.forEach(job -> {
            FlinkJobExecution execution = executionById.get(job.getCurrentExecutionId());
            if (execution != null) {
                job.setCurrentRunningVersionName(execution.getVersionName());
            }
        });
    }

    private void enrichCreatorNames(List<FlinkJob> jobs) {
        Set<Long> creatorIds = jobs.stream()
                .map(FlinkJob::getCreatedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (creatorIds.isEmpty()) {
            return;
        }
        Map<Long, User> usersById = userService.listByIds(creatorIds).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));
        jobs.forEach(job -> {
            User creator = usersById.get(job.getCreatedBy());
            if (creator != null) {
                job.setCreatorName(StringUtils.hasText(creator.getNickname())
                        ? creator.getNickname()
                        : creator.getUsername());
            }
        });
    }

    private void enrichLatestVersionSummary(List<FlinkJob> jobs) {
        enrichLatestVersionSummary(jobs, tenantAccessService.requireCurrentTenantId());
    }

    private void enrichLatestVersionSummary(List<FlinkJob> jobs, Long tenantId) {
        List<Long> jobIds = jobs.stream()
                .map(FlinkJob::getId)
                .filter(Objects::nonNull)
                .toList();
        if (jobIds.isEmpty()) {
            return;
        }
        Map<Long, FlinkJobVersion> latestVersionByJobId = flinkJobVersionMapper
                .selectLatestSummaries(tenantId, jobIds)
                .stream()
                .collect(Collectors.toMap(FlinkJobVersion::getJobId, Function.identity()));
        jobs.forEach(job -> {
            FlinkJobVersion version = latestVersionByJobId.get(job.getId());
            if (version == null) {
                return;
            }
            job.setLatestVersionName(version.getVersionName());
            job.setLatestVersionImageUri(version.getImageUri());
            job.setLatestVersionImagePublishStatus(version.getImagePublishStatus());
            job.setLatestVersionImageBuildTaskId(version.getImageBuildTaskId());
        });
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<FlinkJob> buildJobQuery(
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String k8sStatus,
            String jobType,
            String runtimeMode,
            String sort,
            String order) {
        String trimmedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        String trimmedJobName = StringUtils.hasText(jobName) ? jobName.trim() : null;
        String trimmedJobTags = StringUtils.hasText(jobTags) ? jobTags.trim() : null;
        String[] statusValues = StringUtils.hasText(status) ? status.split(",") : new String[0];
        SortRequestParams sorting = SortRequestParams.of(sort, order, "jobName", JOB_SORT_FIELDS);
        boolean ascending = sorting.isAscending();
        return this.lambdaQuery()
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .and(StringUtils.hasText(trimmedKeyword), wrapper -> applyJobKeywordFilter(wrapper, trimmedKeyword))
                .like(StringUtils.hasText(trimmedJobName), FlinkJob::getJobName, trimmedJobName)
                .like(StringUtils.hasText(trimmedJobTags), FlinkJob::getJobTags, trimmedJobTags)
                .in(statusValues.length > 0, FlinkJob::getStatus, (Object[]) statusValues)
                .func(query -> applyK8sStatusFilter(query, k8sStatus))
                .eq(StringUtils.hasText(jobType), FlinkJob::getJobType, jobType)
                .eq(StringUtils.hasText(runtimeMode), FlinkJob::getRuntimeMode, runtimeMode)
                .orderByAsc(sorting.isSort("jobName") && ascending, FlinkJob::getJobName)
                .orderByDesc(sorting.isSort("jobName") && !ascending, FlinkJob::getJobName)
                .orderByAsc(sorting.isSort("id") && ascending, FlinkJob::getId)
                .orderByDesc(sorting.isSort("id") && !ascending, FlinkJob::getId)
                .orderByAsc(sorting.isSort("updatedAt") && ascending, FlinkJob::getUpdatedAt)
                .orderByDesc(sorting.isSort("updatedAt") && !ascending, FlinkJob::getUpdatedAt)
                .orderByDesc(FlinkJob::getId);
    }

    private void applyJobKeywordFilter(LambdaQueryWrapper<FlinkJob> wrapper, String keyword) {
        Long keywordId = parseLong(keyword);
        if (keywordId != null) {
            wrapper.eq(FlinkJob::getId, keywordId).or();
        }
        wrapper.like(FlinkJob::getJobName, keyword)
                .or()
                .like(FlinkJob::getJobGroup, keyword)
                .or()
                .like(FlinkJob::getFlinkJobId, keyword)
                .or()
                .like(FlinkJob::getDescription, keyword)
                .or()
                .like(FlinkJob::getJobTags, keyword);
    }

    private Long parseLong(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private void applyK8sStatusFilter(
            com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<FlinkJob> query,
            String k8sStatus) {
        if (!StringUtils.hasText(k8sStatus) || "all".equalsIgnoreCase(k8sStatus.trim())) {
            return;
        }
        String normalized = k8sStatus.trim().toLowerCase();
        if ("non_k8s".equals(normalized) || "non-k8s".equals(normalized)) {
            query.and(wrapper -> wrapper
                    .ne(FlinkJob::getExecutionMode, "k8s-application")
                    .or()
                    .isNull(FlinkJob::getExecutionMode));
            return;
        }
        if (!Set.of("not_running", "not-running", "running", "deploying", "abnormal", "finished", "canceled", "cancelled", "suspended")
                .contains(normalized)) {
            log.warn("Ignored unsupported K8s status filter: {}", k8sStatus);
            return;
        }
        query.eq(FlinkJob::getExecutionMode, "k8s-application");
        switch (normalized) {
            case "not_running", "not-running" -> query.and(wrapper -> wrapper
                    .isNull(FlinkJob::getK8sDeploymentName)
                    .or()
                    .eq(FlinkJob::getK8sDeploymentName, ""));
            case "running" -> query
                    .eq(FlinkJob::getStatus, "RUNNING")
                    .isNotNull(FlinkJob::getK8sDeploymentName)
                    .ne(FlinkJob::getK8sDeploymentName, "")
                    .apply(k8sStatusExistsSql("""
                            UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobState', '')) = 'RUNNING'
                            AND UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'lifecycleState', '')) IN ('', 'STABLE')
                            AND UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobManagerDeploymentStatus', '')) IN ('', 'READY')
                            """));
            case "deploying" -> query
                    .in(FlinkJob::getStatus, "SUBMITTING", "RUNNING")
                    .apply(k8sStatusExistsSql("""
                            UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobState', '')) IN ('CREATED', 'INITIALIZING', 'RECONCILING')
                            OR UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'lifecycleState', '')) IN ('DEPLOYING', 'DEPLOYED', 'UPGRADING', 'RECONCILING')
                            OR UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobManagerDeploymentStatus', '')) IN ('DEPLOYING', 'DEPLOYED_NOT_READY', 'MISSING')
                            """));
            case "abnormal" -> query.in(FlinkJob::getStatus, "FAILED", "ERROR");
            case "finished" -> query.eq(FlinkJob::getStatus, "FINISHED");
            case "canceled", "cancelled" -> query.in(FlinkJob::getStatus, "CANCELED", "CANCELLED");
            case "suspended" -> query.eq(FlinkJob::getStatus, "SUSPENDED");
            default -> {
            }
        }
    }

    private String k8sStatusExistsSql(String condition) {
        return """
                EXISTS (
                  SELECT 1
                  FROM rf_job_execution e
                  WHERE e.deleted = 0
                    AND e.id = current_execution_id
                    AND e.operator_status_snapshot IS NOT NULL
                    AND (%s)
                )
                """.formatted(condition.strip());
    }

    public FlinkJob getRequired(Long id) {
        FlinkJob job = lambdaQuery()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .last("LIMIT 1")
                .one();
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        enrichJobList(List.of(job));
        return job;
    }

    public List<FlinkJob> listDefinitionsRequired(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        List<Long> uniqueIds = ids.stream().distinct().toList();
        Map<Long, FlinkJob> jobsById = lambdaQuery()
                .in(FlinkJob::getId, uniqueIds)
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .list()
                .stream()
                .collect(Collectors.toMap(FlinkJob::getId, Function.identity()));
        if (jobsById.size() != uniqueIds.size()) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return uniqueIds.stream().map(jobsById::get).toList();
    }

    public Set<String> listCurrentProjectJobNames() {
        return lambdaQuery()
                .select(FlinkJob::getJobName)
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .list()
                .stream()
                .map(FlinkJob::getJobName)
                .filter(Objects::nonNull)
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    public FlinkJob getRequiredForTenant(Long id, Long tenantId) {
        FlinkJob job = baseMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        enrichJobList(List.of(job), tenantId);
        return job;
    }

    public FlinkK8sDiagnosticsResponse getK8sDiagnostics(Long id, Long executionId) {
        FlinkJob job = getRequired(id);
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJobExecution execution = resolveExecutionForDiagnostics(job, executionId, tenantId);
        Long clusterId = resolveExecutionClusterId(execution, job.getClusterId());
        if (clusterId == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业未绑定 Flink 运行时");
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(clusterId, tenantId);
        if (!FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前作业不是 K8s Application 运行时");
        }
        String deploymentName = execution == null ? resolveK8sDeploymentName(job, null) : execution.getK8sDeploymentName();
        if (!StringUtils.hasText(deploymentName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未找到可诊断的 FlinkDeployment 名称，请先运行 K8s Application 作业");
        }
        return k8sOperatorApplicationSubmitter.diagnose(cluster, deploymentName, job.getId());
    }

    private FlinkJobExecution resolveExecutionForDiagnostics(FlinkJob job, Long executionId, Long tenantId) {
        Long resolvedExecutionId = executionId != null ? executionId : job.getCurrentExecutionId();
        if (resolvedExecutionId == null) {
            return null;
        }
        FlinkJobExecution execution = flinkJobExecutionService.getRuntimeReferenceById(resolvedExecutionId);
        if (execution == null
                || !job.getId().equals(execution.getJobId())
                || !tenantId.equals(execution.getTenantId())) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业执行记录");
        }
        return execution;
    }

    private Long resolveExecutionClusterId(FlinkJobExecution execution, Long fallbackClusterId) {
        return flinkJobExecutionService.resolveRuntimeClusterId(execution, fallbackClusterId);
    }

    private String resolveK8sDeploymentName(FlinkJob job, Long executionId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        if (executionId != null) {
            FlinkJobExecution execution = flinkJobExecutionService.getSummaryById(executionId);
            if (execution == null
                    || !job.getId().equals(execution.getJobId())
                    || !tenantId.equals(execution.getTenantId())) {
                throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业执行记录");
            }
            return execution.getK8sDeploymentName();
        }
        if (StringUtils.hasText(job.getK8sDeploymentName())) {
            return job.getK8sDeploymentName();
        }
        return flinkJobExecutionService.listSummaryByJob(job.getId(), tenantId, 1).stream()
                .map(FlinkJobExecution::getK8sDeploymentName)
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse(null);
    }

    /**
     * 同步 Flink 运行时中的作业运行状态到本地元数据库
     */
    public FlinkJob syncJobStatus(FlinkJob job) {
        return flinkJobStatusSyncService.syncJobStatus(job);
    }

    public FlinkJob syncJobStatusForTenant(FlinkJob job, Long tenantId) {
        return flinkJobStatusSyncService.syncJobStatusForTenant(job, tenantId);
    }

    public FlinkJob createJob(FlinkJob job) {
        job.setTenantId(tenantAccessService.requireCurrentTenantId());
        job.setProjectId(projectAccessService.requireCurrentProjectId());
        FlinkCluster cluster = "SHELL".equalsIgnoreCase(job.getJobType())
                ? null
                : flinkClusterService.getRequired(job.getClusterId());
        validateAndNormalizeDefinition(job, cluster);
        job.setClusterId(cluster == null ? null : cluster.getId());
        job.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        job.setStatus(FlinkJobStatus.CREATED.value());
        job.setPublishStatus(PublishStatus.UNPUBLISHED.value());
        this.save(job);
        log.info("Flink job created: id={}, name={}, type={}", job.getId(), job.getJobName(), job.getJobType());
        return job;
    }

    @Transactional
    public void deleteJob(Long id) {
        FlinkJob job = getRequired(id);
        if (FlinkJobStatus.isStartBlocked(job.getStatus())) {
            job = syncJobStatus(job);
        }
        if (FlinkJobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业正在提交或运行中，请先取消后再删除");
        }
        assertNotReferencedByScheduler(job);
        cleanupK8sResources(job);
        List<FlinkJobVersion> versions = flinkJobVersionMapper.selectList(new LambdaQueryWrapper<FlinkJobVersion>()
                // Keep a non-null column in the projection. MyBatis maps a row whose selected
                // nullable columns are all NULL to a null list element.
                .select(FlinkJobVersion::getId, FlinkJobVersion::getImageUri, FlinkJobVersion::getImageDigest)
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId()));
        Long jobTenantId = job.getTenantId();
        versions.stream()
                .filter(Objects::nonNull)
                .forEach(version -> imageRegistryConfigService.deletePublishedImage(
                        jobTenantId, version.getImageUri(), version.getImageDigest()));
        flinkJobVersionMapper.delete(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId()));
        removeById(id);
    }

    private void assertNotReferencedByScheduler(FlinkJob job) {
        List<SchedulerWorkflowNode> nodes = schedulerWorkflowNodeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .select(SchedulerWorkflowNode::getWorkflowId)
                .eq(SchedulerWorkflowNode::getJobId, job.getId())
                .eq(SchedulerWorkflowNode::getTenantId, job.getTenantId())
                .groupBy(SchedulerWorkflowNode::getWorkflowId));
        Set<Long> workflowIds = nodes.stream()
                .map(SchedulerWorkflowNode::getWorkflowId)
                .filter(Objects::nonNull)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (workflowIds.isEmpty()) {
            return;
        }
        List<SchedulerWorkflow> workflows = schedulerWorkflowMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflow>()
                .select(SchedulerWorkflow::getId, SchedulerWorkflow::getWorkflowName)
                .in(SchedulerWorkflow::getId, workflowIds)
                .eq(SchedulerWorkflow::getTenantId, job.getTenantId())
                .orderByAsc(SchedulerWorkflow::getId));
        String workflowNames = workflows.stream()
                .map(workflow -> StringUtils.hasText(workflow.getWorkflowName()) ? workflow.getWorkflowName() : "工作流 #" + workflow.getId())
                .limit(5)
                .collect(Collectors.joining("、"));
        if (!StringUtils.hasText(workflowNames)) {
            workflowNames = workflowIds.stream()
                    .limit(5)
                    .map(id -> "工作流 #" + id)
                    .collect(Collectors.joining("、"));
        }
        int remaining = Math.max(workflowIds.size() - 5, 0);
        String suffix = remaining > 0 ? " 等 " + workflowIds.size() + " 个工作流" : "";
        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                "作业已被任务调度工作流引用，不能删除。请先从工作流中移除该作业节点：" + workflowNames + suffix);
    }

    private void cleanupK8sResources(FlinkJob job) {
        if ("SHELL".equalsIgnoreCase(job.getJobType())) {
            return;
        }
        java.util.Set<Long> clusterIds = new java.util.LinkedHashSet<>();
        if (job.getClusterId() != null) {
            clusterIds.add(job.getClusterId());
        }
        flinkJobExecutionService.lambdaQuery()
                .eq(FlinkJobExecution::getJobId, job.getId())
                .eq(FlinkJobExecution::getTenantId, job.getTenantId())
                .list()
                .forEach(execution -> {
                    Long clusterId = resolveExecutionClusterId(execution, null);
                    if (clusterId != null) {
                        clusterIds.add(clusterId);
                    }
                });
        for (Long clusterId : clusterIds) {
            FlinkCluster cluster = flinkClusterService.getRequiredForTenant(clusterId, job.getTenantId());
            if (FlinkK8sMode.isApplication(cluster)) {
                k8sOperatorApplicationSubmitter.deleteAllForJob(cluster, job.getId());
            }
        }
    }

    @Transactional
    public void updateJob(Long id, FlinkJob nextJob) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJob existing = getRequiredForTenantForUpdate(id, tenantId);
        nextJob.setId(existing.getId());
        nextJob.setTenantId(existing.getTenantId());
        nextJob.setProjectId(existing.getProjectId());
        nextJob.setCreatedBy(existing.getCreatedBy());
        nextJob.setFlinkJobId(existing.getFlinkJobId());
        nextJob.setK8sDeploymentName(existing.getK8sDeploymentName());
        nextJob.setCurrentExecutionId(existing.getCurrentExecutionId());
        nextJob.setStatus(existing.getStatus());
        nextJob.setApplicationImage(existing.getApplicationImage());
        FlinkCluster cluster = "SHELL".equalsIgnoreCase(nextJob.getJobType())
                ? null
                : flinkClusterService.getRequiredForTenant(nextJob.getClusterId(), existing.getTenantId());
        validateAndNormalizeDefinition(nextJob, cluster);
        nextJob.setPublishStatus(flinkJobVersionService.resolvePublishStatusAfterUpdate(existing, nextJob));
        updateById(nextJob);
    }

    public void validateAndNormalizeDefinition(FlinkJob job, FlinkCluster cluster) {
        FlinkJobDefinitionPolicy.normalize(job);
        if ("SHELL".equalsIgnoreCase(job.getJobType())) {
            if (job.getServerConnectionId() == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业必须绑定目标服务器");
            }
            serverConnectionService.getRequiredForTenant(job.getServerConnectionId(), job.getTenantId());
            validateAlertChannel(job);
            return;
        }
        FlinkJobDefinitionPolicy.validateResourceConfigOwnership(job, objectMapper);
        FlinkJobDefinitionPolicy.validateSqlRuntimeModeConsistency(job);
        FlinkJobDefinitionPolicy.validateRuntimeCompatibility(job, cluster);
        validateAlertChannel(job);
        dependencyValidator.validate(job, cluster.getFlinkVersion());
    }

    public void updateJobGroup(Long id, String jobGroup) {
        FlinkJob job = getRequired(id);
        lambdaUpdate()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getTenantId, job.getTenantId())
                .set(FlinkJob::getJobGroup, normalizeJobGroup(jobGroup))
                .update();
    }

    @Transactional
    public void renameJob(Long id, String jobName) {
        FlinkJob job = getRequiredForTenantForUpdate(id, tenantAccessService.requireCurrentTenantId());
        job.setJobName(jobName.trim());
        String publishStatus = flinkJobVersionService.resolvePublishStatusAfterUpdate(job, job);
        lambdaUpdate()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getTenantId, job.getTenantId())
                .set(FlinkJob::getJobName, job.getJobName())
                .set(FlinkJob::getPublishStatus, publishStatus)
                .update();
    }

    private FlinkJob getRequiredForTenantForUpdate(Long id, Long tenantId) {
        FlinkJob job = baseMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .last("LIMIT 1 FOR UPDATE"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    @Transactional
    public void moveJobGroup(String sourceGroup, String targetGroup) {
        String source = normalizeJobGroup(sourceGroup);
        if (!StringUtils.hasText(source)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "原目录不能为空");
        }
        String target = normalizeJobGroup(targetGroup);
        if (source.equals(target) || (StringUtils.hasText(target) && target.startsWith(source + "/"))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能将目录移动到自己或自己的子目录中");
        }
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long projectId = projectAccessService.requireCurrentProjectId();
        List<FlinkJob> jobs = lambdaQuery()
                .select(FlinkJob::getId, FlinkJob::getJobGroup)
                .eq(FlinkJob::getTenantId, tenantId)
                .eq(FlinkJob::getProjectId, projectId)
                .and(query -> query.eq(FlinkJob::getJobGroup, source)
                        .or()
                        .apply("left(job_group, char_length({0}) + 1) = concat({0}, '/')", source))
                .list();
        for (FlinkJob job : jobs) {
            String nextGroup = remapJobGroup(job.getJobGroup(), source, target);
            if (nextGroup.length() > 128) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "移动后的目录不能超过 128 字符");
            }
        }
        baseMapper.moveGroup(tenantId, projectId, source, target);
    }

    static String remapJobGroup(String jobGroup, String source, String target) {
        if (jobGroup.equals(source)) {
            return target;
        }
        String suffix = jobGroup.substring(source.length() + 1);
        return StringUtils.hasText(target) ? target + "/" + suffix : suffix;
    }

    private static String normalizeJobGroup(String jobGroup) {
        return StringUtils.hasText(jobGroup) ? jobGroup.trim() : "";
    }

    public List<FlinkJobExecution> listExecutions(Long jobId) {
        FlinkJob job = getRequired(jobId);
        if ((StringUtils.hasText(job.getFlinkJobId()) || StringUtils.hasText(job.getK8sDeploymentName()))
                && job.getClusterId() != null) {
            syncJobStatus(job);
        }
        int retention = systemDefaultsService.jobExecutionRetention(job.getTenantId());
        List<FlinkJobExecution> executions = flinkJobExecutionService.listSummaryByJob(
                job.getId(),
                job.getTenantId(),
                retention
        );
        return flinkJobStatusSyncService.syncActiveExecutions(job, executions, retention);
    }

    public List<FlinkJobExecutionResponse> listExecutionResponses(Long jobId) {
        List<FlinkJobExecution> executions = listExecutions(jobId);
        Map<Long, String> creatorNames = userDisplayNames(executions.stream()
                .map(FlinkJobExecution::getCreatedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        return executions.stream()
                .map(execution -> FlinkJobExecutionResponse.from(execution, creatorNames.get(execution.getCreatedBy())))
                .toList();
    }

    public FlinkJobExecutionResponse getExecutionResponse(Long jobId, Long executionId) {
        FlinkJob job = getRequired(jobId);
        FlinkJobExecution execution = flinkJobExecutionService.getDetailByJob(job.getId(), executionId, job.getTenantId());
        if (execution == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业执行记录");
        }
        String creatorName = execution.getCreatedBy() == null
                ? null
                : userDisplayNames(Set.of(execution.getCreatedBy())).get(execution.getCreatedBy());
        return FlinkJobExecutionResponse.from(execution, creatorName);
    }

    private Map<Long, String> userDisplayNames(Set<Long> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        return userService.listByIds(userIds).stream()
                .collect(Collectors.toMap(User::getId, FlinkJobService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private void validateAlertChannel(FlinkJob job) {
        if (job.getAlertChannelId() != null) {
            notificationChannelService.getRequired(job.getAlertChannelId());
        }
    }

}
