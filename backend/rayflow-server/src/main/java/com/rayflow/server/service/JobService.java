package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.DebeziumCdcJobMapper;
import com.rayflow.server.mapper.FlinkCheckpointHistoryMapper;
import com.rayflow.server.mapper.FlinkSavepointMapper;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobLineageMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobLineage;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.model.response.job.JobExecutionResponse;
import com.rayflow.server.model.response.job.JobLineageResponse;
import com.rayflow.server.model.response.job.JobLineageRebuildResponse;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import com.rayflow.server.model.vo.SortRequestParams;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.FlinkJobLineageExtractor;
import com.rayflow.server.service.submit.FlinkSqlLineageExtractor;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * 通用作业服务，管理 Flink 与 Shell 作业。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class JobService extends ServiceImpl<JobMapper, Job> {

    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final JobExecutionService jobExecutionService;
    private final JobExecutionMapper jobExecutionMapper;
    private final JobLineageMapper jobLineageMapper;
    @Autowired
    private DebeziumCdcJobMapper debeziumCdcJobMapper;
    private final PaimonCatalogMapper paimonCatalogMapper;
    private final VariableService variableService;
    private final FlinkSavepointMapper flinkSavepointMapper;
    private final FlinkCheckpointHistoryMapper flinkCheckpointHistoryMapper;
    private final JobStatusSyncService jobStatusSyncService;
    private final JobVersionMapper jobVersionMapper;
    private final JobVersionService jobVersionService;
    private final SystemDefaultsService systemDefaultsService;
    private final ImageRegistryConfigService imageRegistryConfigService;
    private final NotificationChannelService notificationChannelService;
    private final UserService userService;
    private final JobDependencyValidator dependencyValidator;
    private final ServerConnectionService serverConnectionService;
    private final StarRocksConnectionService starRocksConnectionService;
    private final SchedulerWorkflowMapper schedulerWorkflowMapper;
    private final SchedulerWorkflowNodeMapper schedulerWorkflowNodeMapper;
    private final SchedulerNodeExecutionMapper schedulerNodeExecutionMapper;
    private final ObjectMapper objectMapper;

    private static final Set<String> JOB_SORT_FIELDS = Set.of("updatedAt", "jobName", "id");

    public IPage<Job> pageJobs(Page<Job> page) {
        return pageJobs(page, null, null, null, null, null, null, null, null, null);
    }

    public IPage<Job> pageJobSummaries(Page<Job> page, String keyword) {
        return pageJobSummaries(page, keyword, null);
    }

    public IPage<Job> pageJobSummaries(Page<Job> page, String keyword, List<String> permittedJobTypes) {
        String trimmedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        IPage<Job> result = lambdaQuery()
                .select(Job::getId, Job::getJobName, Job::getJobGroup,
                        Job::getJobType, Job::getRuntimeMode, Job::getSubmitType,
                        Job::getParallelism, Job::getClusterId, Job::getServerConnectionId,
                        Job::getStarrocksConnectionId, Job::getStatus,
                        Job::getPublishStatus, Job::getFlinkJobId, Job::getDescription,
                        Job::getJobTags, Job::getCreatedBy, Job::getCreatedAt, Job::getUpdatedAt)
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .in(permittedJobTypes != null, Job::getJobType, permittedJobTypes)
                .and(StringUtils.hasText(trimmedKeyword), wrapper -> applyJobKeywordFilter(wrapper, trimmedKeyword))
                .orderByAsc(Job::getJobName)
                .orderByAsc(Job::getId)
                .page(page);
        enrichActorNames(result.getRecords());
        enrichLatestVersionSummary(result.getRecords());
        enrichSchedulerWorkflowReferences(result.getRecords(), tenantAccessService.requireCurrentTenantId());
        enrichStoredLineage(result.getRecords(), tenantAccessService.requireCurrentTenantId());
        return result;
    }

    public IPage<Job> pageJobs(
            Page<Job> page,
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String k8sStatus,
            String jobType,
            String runtimeMode,
            String sort,
            String order) {
        return pageJobs(page, keyword, jobName, jobTags, status, k8sStatus, jobType, runtimeMode, sort, order, null);
    }

    public IPage<Job> pageJobs(
            Page<Job> page,
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String k8sStatus,
            String jobType,
            String runtimeMode,
            String sort,
            String order,
            List<String> permittedJobTypes) {
        return pageJobs(page, keyword, jobName, jobTags, status, k8sStatus, jobType, runtimeMode, sort, order,
                null, permittedJobTypes);
    }

    public IPage<Job> pageJobs(
            Page<Job> page, String keyword, String jobName, String jobTags, String status, String k8sStatus,
            String jobType, String runtimeMode, String sort, String order, String targets,
            List<String> permittedJobTypes) {
        IPage<Job> result = buildJobQuery(keyword, jobName, jobTags, status, k8sStatus, jobType, runtimeMode, sort, order,
                targets, permittedJobTypes)
                .page(page);
        enrichJobList(result.getRecords());
        return result;
    }

    private void enrichJobList(List<Job> jobs) {
        enrichJobList(jobs, tenantAccessService.requireCurrentTenantId());
    }

    private void enrichJobList(List<Job> jobs, Long tenantId) {
        enrichLastRunTimes(jobs, tenantId);
        enrichActorNames(jobs);
        enrichLatestVersionSummary(jobs, tenantId);
        enrichCurrentRunningVersionSummary(jobs, tenantId);
        enrichCurrentK8sRuntimeStatus(jobs, tenantId);
    }

    private void enrichCurrentK8sRuntimeStatus(List<Job> jobs, Long tenantId) {
        List<Long> k8sJobIds = jobs.stream()
                .filter(job -> "k8s-application".equalsIgnoreCase(job.getExecutionMode()))
                .map(Job::getId)
                .filter(Objects::nonNull)
                .toList();
        if (k8sJobIds.isEmpty()) return;
        Map<Long, String> snapshots = jobExecutionMapper.selectCurrentOperatorSnapshots(k8sJobIds, tenantId).stream()
                .filter(execution -> execution.getJobId() != null && execution.getOperatorStatusSnapshot() != null)
                .collect(Collectors.toMap(JobExecution::getJobId, JobExecution::getOperatorStatusSnapshot));
        jobs.stream()
                .filter(job -> "k8s-application".equalsIgnoreCase(job.getExecutionMode()))
                .forEach(job -> job.setK8sRuntimeStatus(resolveK8sRuntimeStatus(
                        job, snapshots.get(job.getId()))));
    }

    private String resolveK8sRuntimeStatus(Job job, String snapshot) {
        String jobStatus = StringUtils.hasText(job.getStatus()) ? job.getStatus().trim().toUpperCase(Locale.ROOT) : "";
        if (Set.of("FAILED", "ERROR").contains(jobStatus)) return "ABNORMAL";
        if (Set.of("FINISHED", "CANCELED", "CANCELLED", "SUSPENDED").contains(jobStatus)) return jobStatus;
        if (!StringUtils.hasText(job.getK8sDeploymentName())) return "NOT_RUNNING";
        if (!StringUtils.hasText(snapshot)) return "UNKNOWN";
        try {
            JsonNode status = objectMapper.readTree(snapshot);
            String jobState = jsonStatusValue(status, "jobState");
            String lifecycleState = jsonStatusValue(status, "lifecycleState");
            String jobManagerStatus = jsonStatusValue(status, "jobManagerDeploymentStatus");
            if (("SUBMITTING".equals(jobStatus) || "RUNNING".equals(jobStatus))
                    && (Set.of("CREATED", "INITIALIZING", "RECONCILING").contains(jobState)
                    || Set.of("DEPLOYING", "DEPLOYED", "UPGRADING", "RECONCILING").contains(lifecycleState)
                    || Set.of("DEPLOYING", "DEPLOYED_NOT_READY", "MISSING").contains(jobManagerStatus))) {
                return "DEPLOYING";
            }
            if ("RUNNING".equals(jobStatus)
                    && "RUNNING".equals(jobState)
                    && Set.of("", "STABLE").contains(lifecycleState)
                    && Set.of("", "READY").contains(jobManagerStatus)) {
                return "RUNNING";
            }
            return "UNKNOWN";
        } catch (Exception e) {
            log.debug("Cannot parse current K8s operator status: jobId={}, error={}", job.getId(), e.getMessage());
            return "UNKNOWN";
        }
    }

    private String jsonStatusValue(JsonNode status, String field) {
        return status.path(field).asText("").trim().toUpperCase(Locale.ROOT);
    }

    private void enrichLastRunTimes(List<Job> jobs, Long tenantId) {
        List<Long> jobIds = jobs.stream().map(Job::getId).filter(Objects::nonNull).toList();
        if (jobIds.isEmpty()) return;
        Map<Long, JobExecution> lastRunByJob = jobExecutionService.getBaseMapper()
                .selectLastRunTimes(jobIds, tenantId).stream()
                .filter(execution -> execution.getJobId() != null)
                .collect(Collectors.toMap(JobExecution::getJobId, Function.identity()));
        jobs.forEach(job -> {
            JobExecution execution = lastRunByJob.get(job.getId());
            if (execution != null) {
                job.setLastRunTime(execution.getStartTime());
                job.setLastRunBy(execution.getCreatedBy());
            }
        });
    }

    private void enrichSchedulerWorkflowReferences(List<Job> jobs, Long tenantId) {
        List<Long> jobIds = jobs.stream().map(Job::getId).filter(Objects::nonNull).toList();
        if (jobIds.isEmpty()) return;
        Map<Long, List<String>> workflowNamesByJob = schedulerWorkflowNodeMapper
                .selectWorkflowReferences(jobIds, tenantId).stream()
                .filter(reference -> reference.getJobId() != null)
                .collect(Collectors.groupingBy(
                        SchedulerWorkflowNode::getJobId,
                        Collectors.mapping(SchedulerWorkflowNode::getWorkflowName, Collectors.toList())));
        jobs.forEach(job -> job.setSchedulerWorkflowNames(workflowNamesByJob.getOrDefault(job.getId(), List.of())));
    }

    private void enrichStoredLineage(List<Job> jobs, Long tenantId) {
        List<Long> jobIds = jobs.stream().map(Job::getId).filter(Objects::nonNull).toList();
        if (jobIds.isEmpty()) return;
        Map<Long, List<JobLineage>> lineageByJob = jobLineageMapper.selectList(
                        new LambdaQueryWrapper<JobLineage>().eq(JobLineage::getTenantId, tenantId).in(JobLineage::getJobId, jobIds))
                .stream().collect(Collectors.groupingBy(JobLineage::getJobId));
        jobs.forEach(job -> {
            List<JobLineage> edges = lineageByJob.getOrDefault(job.getId(), List.of());
            job.setLineageSources(edges.stream().map(JobLineage::getSourceTable).distinct().sorted().toList());
            job.setLineageTargets(edges.stream().map(JobLineage::getTargetTable).distinct().sorted().toList());
        });
    }

    public List<JobLineageResponse> listLineageGraph() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<JobLineage> storedEdges = jobLineageMapper.listForTenant(tenantId);
        Set<Long> jobIds = storedEdges.stream().map(JobLineage::getJobId).collect(Collectors.toSet());
        Map<Long, Job> lineageJobs = jobIds.isEmpty() ? Map.of() : baseMapper.selectList(new LambdaQueryWrapper<Job>()
                        .select(Job::getId, Job::getJobName, Job::getStatus, Job::getJobType,
                                Job::getMainClass, Job::getArgs, Job::getGenerateLineage)
                        .eq(Job::getTenantId, tenantId).in(Job::getId, jobIds).eq(Job::getGenerateLineage, true))
                .stream().filter(FlinkJobLineageExtractor::supports)
                .collect(Collectors.toMap(Job::getId, job -> job));
        List<JobLineage> edges = storedEdges.stream().filter(edge -> lineageJobs.containsKey(edge.getJobId())).toList();
        List<JobLineageResponse> response = edges.stream().map(edge -> JobLineageResponse.builder()
                .jobId(edge.getJobId()).jobName(lineageJobs.get(edge.getJobId()).getJobName())
                .jobType(lineageJobs.get(edge.getJobId()).getJobType())
                .runtimeModeSnapshot(edge.getRuntimeModeSnapshot())
                .status(lineageJobs.get(edge.getJobId()).getStatus())
                .sourceTable(lineageSourceLabel(edge))
                .sourceType(edge.getSourceType()).targetTable(edge.getTargetTable())
                .statementIndex(edge.getStatementIndex()).build()).collect(Collectors.toList());
        List<DebeziumCdcJob> debeziumJobs = debeziumCdcJobMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJob>()
                .eq(DebeziumCdcJob::getTenantId, tenantId)
                .eq(DebeziumCdcJob::getStatus, "ACTIVE")
                .eq(DebeziumCdcJob::getDeleted, 0));
        for (DebeziumCdcJob job : debeziumJobs) {
            for (FlinkSqlLineageExtractor.Edge edge : DebeziumLineageExtractor.extract(job, objectMapper)) {
                response.add(JobLineageResponse.builder()
                        // Debezium and Flink jobs use separate ID sequences. Negative IDs keep graph node IDs distinct.
                        .jobId(-job.getId())
                        .jobDisplayId(job.getId())
                        .jobName(job.getJobName())
                        .jobType("DEBEZIUM")
                        .runtimeModeSnapshot("STREAMING")
                        .status(job.getStatus())
                        .sourceTable(edge.sourceTable())
                        .sourceType(edge.sourceType())
                        .targetTable(edge.targetTable())
                        .statementIndex(edge.statementIndex())
                        .build());
            }
        }
        return response;
    }

    private String lineageSourceLabel(JobLineage edge) {
        if ("VALUES".equalsIgnoreCase(edge.getSourceType())) return "常量值";
        if ("LITERAL".equalsIgnoreCase(edge.getSourceType())) return "常量表达式";
        if ("UNKNOWN".equalsIgnoreCase(edge.getSourceType())) return "未识别来源";
        return edge.getSourceTable();
    }

    private int rebuildStoredLineage(Job job, List<PaimonCatalog> catalogs, Map<String, String> sourceTableNamesByKafkaTopic) {
        jobLineageMapper.deleteForJob(job.getId(), job.getTenantId());
        Job resolvedJob = new Job();
        resolvedJob.setJobType(job.getJobType());
        resolvedJob.setMainClass(job.getMainClass());
        resolvedJob.setTenantId(job.getTenantId());
        resolvedJob.setContent(variableService.renderText(job.getContent(), job.getTenantId(), Map.of(), false));
        resolvedJob.setArgs(variableService.renderText(job.getArgs(), job.getTenantId(), Map.of(), false));
        List<FlinkSqlLineageExtractor.Edge> edges = FlinkJobLineageExtractor.extract(
                resolvedJob, catalogs, sourceTableNamesByKafkaTopic);
        for (FlinkSqlLineageExtractor.Edge edge : edges) {
            JobLineage lineage = new JobLineage();
            lineage.setTenantId(job.getTenantId());
            lineage.setJobId(job.getId());
            lineage.setRuntimeModeSnapshot(job.getRuntimeMode());
            lineage.setSourceTable(edge.sourceTable());
            lineage.setSourceType(edge.sourceType());
            lineage.setTargetTable(edge.targetTable());
            lineage.setStatementIndex(edge.statementIndex());
            jobLineageMapper.insert(lineage);
        }
        return edges.size();
    }

    @Transactional
    public JobLineageRebuildResponse rebuildCurrentTenantLineage() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<Job> candidateJobs = baseMapper.selectList(new LambdaQueryWrapper<Job>()
                .select(Job::getId, Job::getTenantId, Job::getJobType, Job::getContent,
                        Job::getMainClass, Job::getArgs, Job::getRuntimeMode)
                .eq(Job::getTenantId, tenantId)
                .in(Job::getJobType, "SQL", "JAR")
                .eq(Job::getGenerateLineage, true)
                .eq(Job::getDeleted, 0));
        List<PaimonCatalog> catalogs = paimonCatalogMapper.selectList(
                new LambdaQueryWrapper<PaimonCatalog>().eq(PaimonCatalog::getTenantId, tenantId));
        Map<String, String> sourceTableNamesByKafkaTopic = loadDebeziumSourceTableNames(tenantId);
        int processedJobCount = 0;
        int relationCount = 0;
        for (Job job : candidateJobs) {
            if (!FlinkJobLineageExtractor.supports(job)) {
                jobLineageMapper.deleteForJob(job.getId(), tenantId);
                continue;
            }
            processedJobCount++;
            relationCount += rebuildStoredLineage(job, catalogs, sourceTableNamesByKafkaTopic);
        }
        return JobLineageRebuildResponse.builder()
                .processedJobCount(processedJobCount)
                .relationCount(relationCount)
                .build();
    }

    private Map<String, String> loadDebeziumSourceTableNames(Long tenantId) {
        Map<String, Set<String>> sourceNamesByTopic = new HashMap<>();
        List<DebeziumCdcJob> debeziumJobs = debeziumCdcJobMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJob>()
                .eq(DebeziumCdcJob::getTenantId, tenantId)
                .eq(DebeziumCdcJob::getStatus, "ACTIVE")
                .eq(DebeziumCdcJob::getDeleted, 0));
        for (DebeziumCdcJob job : debeziumJobs) {
            for (FlinkSqlLineageExtractor.Edge edge : DebeziumLineageExtractor.extract(job, objectMapper)) {
                String target = edge.targetTable();
                if (!target.startsWith("kafka://")) continue;
                String source = edge.sourceTable();
                int lastSeparator = Math.max(source.lastIndexOf('.'), source.lastIndexOf('/'));
                if (lastSeparator < 0 || lastSeparator == source.length() - 1) continue;
                String topic = target.substring("kafka://".length()).toLowerCase(Locale.ROOT);
                sourceNamesByTopic.computeIfAbsent(topic, ignored -> new LinkedHashSet<>())
                        .add(source.substring(lastSeparator + 1));
            }
        }
        Map<String, String> uniqueNamesByTopic = new HashMap<>();
        sourceNamesByTopic.forEach((topic, names) -> {
            if (names.size() == 1) uniqueNamesByTopic.put(topic, names.iterator().next());
        });
        return uniqueNamesByTopic;
    }

    private void enrichCurrentRunningVersionSummary(List<Job> jobs, Long tenantId) {
        List<Long> executionIds = jobs.stream()
                .filter(job -> JobStatus.isActive(job.getStatus()))
                .map(Job::getCurrentExecutionId)
                .filter(Objects::nonNull)
                .toList();
        if (executionIds.isEmpty()) {
            return;
        }
        Map<Long, JobExecution> executionById = jobExecutionService
                .listRuntimeVersionReferences(executionIds, tenantId)
                .stream()
                .collect(Collectors.toMap(JobExecution::getId, Function.identity()));
        jobs.forEach(job -> {
            JobExecution execution = executionById.get(job.getCurrentExecutionId());
            if (execution != null) {
                job.setCurrentRunningVersionName(execution.getVersionName());
            }
        });
    }

    private void enrichActorNames(List<Job> jobs) {
        Set<Long> actorIds = jobs.stream()
                .flatMap(job -> Stream.of(job.getCreatedBy(), job.getUpdatedBy(), job.getLastRunBy()))
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (actorIds.isEmpty()) {
            return;
        }
        Map<Long, User> usersById = userService.listByIds(actorIds).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));
        jobs.forEach(job -> {
            User creator = usersById.get(job.getCreatedBy());
            if (creator != null) {
                job.setCreatorName(StringUtils.hasText(creator.getNickname())
                        ? creator.getNickname()
                        : creator.getUsername());
            }
            User updater = usersById.get(job.getUpdatedBy());
            if (updater != null) {
                job.setUpdaterName(StringUtils.hasText(updater.getNickname())
                        ? updater.getNickname()
                        : updater.getUsername());
            }
            User runner = usersById.get(job.getLastRunBy());
            if (runner != null) {
                job.setLastRunName(StringUtils.hasText(runner.getNickname())
                        ? runner.getNickname()
                        : runner.getUsername());
            }
        });
    }

    private void enrichLatestVersionSummary(List<Job> jobs) {
        enrichLatestVersionSummary(jobs, tenantAccessService.requireCurrentTenantId());
    }

    private void enrichLatestVersionSummary(List<Job> jobs, Long tenantId) {
        List<Long> jobIds = jobs.stream()
                .map(Job::getId)
                .filter(Objects::nonNull)
                .toList();
        if (jobIds.isEmpty()) {
            return;
        }
        Map<Long, JobVersion> latestVersionByJobId = jobVersionMapper
                .selectLatestSummaries(tenantId, jobIds)
                .stream()
                .collect(Collectors.toMap(JobVersion::getJobId, Function.identity()));
        jobs.forEach(job -> {
            JobVersion version = latestVersionByJobId.get(job.getId());
            if (version == null) {
                return;
            }
            job.setLatestVersionName(version.getVersionName());
            job.setLatestVersionImageUri(version.getImageUri());
            job.setLatestVersionImagePublishStatus(version.getImagePublishStatus());
            job.setLatestVersionImageBuildTaskId(version.getImageBuildTaskId());
        });
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<Job> buildJobQuery(
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String k8sStatus,
            String jobType,
            String runtimeMode,
            String sort,
            String order,
            String targets,
            List<String> permittedJobTypes) {
        String trimmedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        String trimmedJobName = StringUtils.hasText(jobName) ? jobName.trim() : null;
        String trimmedJobTags = StringUtils.hasText(jobTags) ? jobTags.trim() : null;
        String[] statusValues = StringUtils.hasText(status) ? status.split(",") : new String[0];
        Map<String, Set<Long>> targetFilters = parseTargetFilters(targets);
        SortRequestParams sorting = SortRequestParams.of(sort, order, "jobName", JOB_SORT_FIELDS);
        boolean ascending = sorting.isAscending();
        return this.lambdaQuery()
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(trimmedKeyword), wrapper -> applyJobKeywordFilter(wrapper, trimmedKeyword))
                .like(StringUtils.hasText(trimmedJobName), Job::getJobName, trimmedJobName)
                .like(StringUtils.hasText(trimmedJobTags), Job::getJobTags, trimmedJobTags)
                .in(statusValues.length > 0, Job::getStatus, (Object[]) statusValues)
                .func(query -> applyK8sStatusFilter(query, k8sStatus))
                .eq(StringUtils.hasText(jobType), Job::getJobType, jobType)
                .in(permittedJobTypes != null, Job::getJobType, permittedJobTypes)
                .eq(StringUtils.hasText(runtimeMode), Job::getRuntimeMode, runtimeMode)
                .and(StringUtils.hasText(targets), wrapper -> {
                    if (targetFilters.isEmpty()) {
                        wrapper.eq(Job::getId, -1L);
                        return;
                    }
                    boolean[] first = {true};
                    targetFilters.forEach((type, ids) -> {
                        if (ids.isEmpty()) return;
                        if (!first[0]) wrapper.or();
                        switch (type) {
                            case "FLINK" -> wrapper.in(Job::getClusterId, ids);
                            case "SHELL" -> wrapper.in(Job::getServerConnectionId, ids);
                            case "STARROCKS" -> wrapper.in(Job::getStarrocksConnectionId, ids);
                            default -> { }
                        }
                        first[0] = false;
                    });
                })
                .orderByAsc(sorting.isSort("jobName") && ascending, Job::getJobName)
                .orderByDesc(sorting.isSort("jobName") && !ascending, Job::getJobName)
                .orderByAsc(sorting.isSort("id") && ascending, Job::getId)
                .orderByDesc(sorting.isSort("id") && !ascending, Job::getId)
                .orderByAsc(sorting.isSort("updatedAt") && ascending, Job::getUpdatedAt)
                .orderByDesc(sorting.isSort("updatedAt") && !ascending, Job::getUpdatedAt)
                .orderByDesc(Job::getId);
    }

    private Map<String, Set<Long>> parseTargetFilters(String targets) {
        Map<String, Set<Long>> filters = new HashMap<>();
        if (!StringUtils.hasText(targets)) return filters;
        for (String target : targets.split(",")) {
            String[] parts = target.split(":", 2);
            if (parts.length != 2 || !Set.of("FLINK", "SHELL", "STARROCKS").contains(parts[0])) continue;
            try {
                filters.computeIfAbsent(parts[0], ignored -> new LinkedHashSet<>()).add(Long.parseLong(parts[1]));
            } catch (NumberFormatException ignored) {
                // Ignore malformed target IDs; a request containing no valid targets matches no jobs.
            }
        }
        return filters;
    }

    private void applyJobKeywordFilter(LambdaQueryWrapper<Job> wrapper, String keyword) {
        Long keywordId = parseLong(keyword);
        if (keywordId != null) {
            wrapper.eq(Job::getId, keywordId).or();
        }
        wrapper.like(Job::getJobName, keyword)
                .or()
                .like(Job::getJobGroup, keyword)
                .or()
                .like(Job::getFlinkJobId, keyword)
                .or()
                .like(Job::getDescription, keyword)
                .or()
                .like(Job::getJobTags, keyword);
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
            com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<Job> query,
            String k8sStatus) {
        if (!StringUtils.hasText(k8sStatus) || "all".equalsIgnoreCase(k8sStatus.trim())) {
            return;
        }
        String normalized = k8sStatus.trim().toLowerCase();
        if ("non_k8s".equals(normalized) || "non-k8s".equals(normalized)) {
            query.and(wrapper -> wrapper
                    .notIn(Job::getExecutionMode, "k8s-application", "k8s-session")
                    .or()
                    .isNull(Job::getExecutionMode));
            return;
        }
        if (!Set.of("not_running", "not-running", "running", "submitting", "deploying", "abnormal", "finished", "canceled", "cancelled", "suspended")
                .contains(normalized)) {
            log.warn("Ignored unsupported K8s status filter: {}", k8sStatus);
            return;
        }
        switch (normalized) {
            case "not_running", "not-running" -> query.and(wrapper -> wrapper
                    .and(application -> application.eq(Job::getExecutionMode, "k8s-application")
                            .and(deployment -> deployment.isNull(Job::getK8sDeploymentName)
                                    .or().eq(Job::getK8sDeploymentName, "")))
                    .or(session -> session.eq(Job::getExecutionMode, "k8s-session")
                            .notIn(Job::getStatus, "RUNNING", "SUBMITTING")));
            case "running" -> query.and(wrapper -> wrapper
                    .and(application -> application.eq(Job::getExecutionMode, "k8s-application")
                            .eq(Job::getStatus, "RUNNING")
                            .isNotNull(Job::getK8sDeploymentName)
                            .ne(Job::getK8sDeploymentName, "")
                            .apply(k8sStatusExistsSql("""
                            UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobState', '')) = 'RUNNING'
                            AND UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'lifecycleState', '')) IN ('', 'STABLE')
                            AND UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobManagerDeploymentStatus', '')) IN ('', 'READY')
                            """)))
                    .or(session -> session.eq(Job::getExecutionMode, "k8s-session")
                            .eq(Job::getStatus, "RUNNING")));
            case "submitting" -> query.eq(Job::getExecutionMode, "k8s-session")
                    .eq(Job::getStatus, "SUBMITTING");
            case "deploying" -> query.and(wrapper -> wrapper
                    .and(application -> application.eq(Job::getExecutionMode, "k8s-application")
                            .in(Job::getStatus, "SUBMITTING", "RUNNING")
                            .isNotNull(Job::getK8sDeploymentName)
                            .ne(Job::getK8sDeploymentName, "")
                            .apply(k8sStatusExistsSql("""
                            UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobState', '')) IN ('CREATED', 'INITIALIZING', 'RECONCILING')
                            OR UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'lifecycleState', '')) IN ('DEPLOYING', 'DEPLOYED', 'UPGRADING', 'RECONCILING')
                            OR UPPER(COALESCE(e.operator_status_snapshot::jsonb ->> 'jobManagerDeploymentStatus', '')) IN ('DEPLOYING', 'DEPLOYED_NOT_READY', 'MISSING')
                            """)))
                    .or(session -> session.eq(Job::getExecutionMode, "k8s-session")
                            .eq(Job::getStatus, "SUBMITTING")));
            case "abnormal" -> query.and(wrapper -> wrapper
                    .in(Job::getStatus, "FAILED", "ERROR")
                    .in(Job::getExecutionMode, "k8s-application", "k8s-session"));
            case "finished" -> query.and(wrapper -> wrapper
                    .eq(Job::getStatus, "FINISHED")
                    .in(Job::getExecutionMode, "k8s-application", "k8s-session"));
            case "canceled", "cancelled" -> query.and(wrapper -> wrapper
                    .in(Job::getStatus, "CANCELED", "CANCELLED")
                    .in(Job::getExecutionMode, "k8s-application", "k8s-session"));
            case "suspended" -> query.and(wrapper -> wrapper
                    .eq(Job::getStatus, "SUSPENDED")
                    .in(Job::getExecutionMode, "k8s-application", "k8s-session"));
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

    public Job getRequired(Long id) {
        Job job = lambdaQuery()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        enrichJobList(List.of(job));
        return job;
    }

    public List<Job> listDefinitionsRequired(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        List<Long> uniqueIds = ids.stream().distinct().toList();
        Map<Long, Job> jobsById = lambdaQuery()
                .in(Job::getId, uniqueIds)
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .list()
                .stream()
                .collect(Collectors.toMap(Job::getId, Function.identity()));
        if (jobsById.size() != uniqueIds.size()) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return uniqueIds.stream().map(jobsById::get).toList();
    }

    public Set<String> listCurrentTenantJobNames() {
        return lambdaQuery()
                .select(Job::getJobName)
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .list()
                .stream()
                .map(Job::getJobName)
                .filter(Objects::nonNull)
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    public Job getRequiredForTenant(Long id, Long tenantId) {
        Job job = baseMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        enrichJobList(List.of(job), tenantId);
        return job;
    }

    public FlinkK8sDiagnosticsResponse getK8sDiagnostics(Long id, Long executionId) {
        Job job = getRequired(id);
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        JobExecution execution = resolveExecutionForDiagnostics(job, executionId, tenantId);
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

    private JobExecution resolveExecutionForDiagnostics(Job job, Long executionId, Long tenantId) {
        Long resolvedExecutionId = executionId != null ? executionId : job.getCurrentExecutionId();
        if (resolvedExecutionId == null) {
            return null;
        }
        JobExecution execution = jobExecutionService.getRuntimeReferenceById(resolvedExecutionId);
        if (execution == null
                || !job.getId().equals(execution.getJobId())
                || !tenantId.equals(execution.getTenantId())) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业执行记录");
        }
        return execution;
    }

    private Long resolveExecutionClusterId(JobExecution execution, Long fallbackClusterId) {
        return jobExecutionService.resolveRuntimeClusterId(execution, fallbackClusterId);
    }

    private String resolveK8sDeploymentName(Job job, Long executionId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        if (executionId != null) {
            JobExecution execution = jobExecutionService.getSummaryById(executionId);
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
        return jobExecutionService.listSummaryByJob(job.getId(), tenantId, 1).stream()
                .map(JobExecution::getK8sDeploymentName)
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse(null);
    }

    /**
     * 同步 Flink 运行时中的作业运行状态到本地元数据库
     */
    public Job syncJobStatus(Job job) {
        return jobStatusSyncService.syncJobStatus(job);
    }

    public Job syncJobStatusForTenant(Job job, Long tenantId) {
        return jobStatusSyncService.syncJobStatusForTenant(job, tenantId);
    }

    @Transactional
    public Job createJob(Job job) {
        job.setTenantId(tenantAccessService.requireCurrentTenantId());
        if (isUdfJob(job)) {
            job.setDependencyRefs(null);
        }
        FlinkCluster cluster = isNonFlinkJob(job)
                ? null
                : flinkClusterService.getRequired(job.getClusterId());
        validateAndNormalizeDefinition(job, cluster);
        job.setClusterId(cluster == null ? null : cluster.getId());
        User currentUser = tenantAccessService.requireCurrentUser();
        Long userId = currentUser.getId();
        job.setCreatedBy(userId);
        job.setUpdatedBy(userId);
        String actorName = StringUtils.hasText(currentUser.getNickname())
                ? currentUser.getNickname()
                : currentUser.getUsername();
        job.setCreatorName(actorName);
        job.setUpdaterName(actorName);
        job.setStatus(JobStatus.CREATED.value());
        job.setPublishStatus(PublishStatus.UNPUBLISHED.value());
        this.save(job);
        log.info("Flink job created: id={}, name={}, type={}", job.getId(), job.getJobName(), job.getJobType());
        return job;
    }

    @Transactional
    public void deleteJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        if (JobStatus.isStartBlocked(job.getStatus())) {
            job = syncJobStatus(job);
        }
        if (JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业正在提交或运行中，请先取消后再删除");
        }
        long nonTerminalExecutionCount = jobExecutionMapper.countNonTerminalByJob(job.getId(), job.getTenantId());
        if (nonTerminalExecutionCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业仍有未结束的执行记录，请等待任务结束后再删除");
        }
        assertNotReferencedByScheduler(job);
        List<JobVersion> versions = jobVersionMapper.selectAllForJobDeletion(job.getId(), job.getTenantId());
        if (versions.stream().anyMatch(version -> PublishStatus.BUILDING.value().equalsIgnoreCase(version.getImagePublishStatus()))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业存在镜像构建中的版本，请等待构建完成后再删除");
        }
        cleanupK8sResources(job);
        Set<String> cleanedImages = new LinkedHashSet<>();
        for (JobVersion version : versions) {
            if (!StringUtils.hasText(version.getImageUri())) continue;
            String digest = version.getImageDigest();
            String imageKey = version.getImageUri() + "#" + (digest == null ? "" : digest);
            if (!cleanedImages.add(imageKey)) continue;
            if (jobVersionMapper.countActiveImageReferences(job.getId(), version.getImageUri(), digest) > 0) {
                log.info("Retaining shared application image for other jobs: jobId={}, image={}", job.getId(), version.getImageUri());
                continue;
            }
            imageRegistryConfigService.deletePublishedImageOrThrow(job.getTenantId(), version.getImageUri(), digest);
        }
        schedulerWorkflowNodeMapper.detachJobReferences(job.getId(), job.getTenantId());
        schedulerNodeExecutionMapper.detachJobReferences(job.getId(), job.getTenantId());
        flinkSavepointMapper.hardDeleteByJob(job.getId(), job.getTenantId());
        flinkCheckpointHistoryMapper.hardDeleteByJob(job.getId(), job.getTenantId());
        jobExecutionMapper.hardDeleteByJob(job.getId(), job.getTenantId());
        jobVersionMapper.hardDeleteByJob(job.getId(), job.getTenantId());
        if (baseMapper.hardDeleteById(job.getId(), job.getTenantId()) != 1) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    private void assertNotReferencedByScheduler(Job job) {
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

    private void cleanupK8sResources(Job job) {
        if ("SHELL".equalsIgnoreCase(job.getJobType())) {
            return;
        }
        java.util.Set<Long> clusterIds = new java.util.LinkedHashSet<>();
        if (job.getClusterId() != null) {
            clusterIds.add(job.getClusterId());
        }
        jobExecutionService.lambdaQuery()
                .eq(JobExecution::getJobId, job.getId())
                .eq(JobExecution::getTenantId, job.getTenantId())
                .list()
                .forEach(execution -> {
                    Long clusterId = resolveExecutionClusterId(execution, null);
                    if (clusterId != null) {
                        clusterIds.add(clusterId);
                    }
                });
        for (Long clusterId : clusterIds) {
            FlinkCluster cluster;
            try {
                cluster = flinkClusterService.getRequiredForTenant(clusterId, job.getTenantId());
            } catch (BusinessException e) {
                if (e.getHttpStatus() != 404) {
                    throw e;
                }
                // Historical executions can reference a cluster that was soft-deleted.
                // In that case there is no cluster configuration left to contact; the
                // job is already terminal (checked by deleteJob), so skip its runtime cleanup.
                log.warn("Skipping K8s cleanup for jobId={} because Flink clusterId={} no longer exists",
                        job.getId(), clusterId);
                continue;
            }
            if (FlinkK8sMode.isApplication(cluster)) {
                k8sOperatorApplicationSubmitter.deleteAllForJob(cluster, job.getId());
            }
        }
    }

    @Transactional
    public void updateJob(Long id, Job nextJob) {
        updateJobDefinition(id, nextJob, false);
    }

    @Transactional
    public void overwriteJobDefinition(Long id, Job nextJob) {
        updateJobDefinition(id, nextJob, true);
    }

    private void updateJobDefinition(Long id, Job nextJob, boolean replaceDefinition) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Job existing = getRequiredForTenantForUpdate(id, tenantId);
        nextJob.setId(existing.getId());
        nextJob.setTenantId(existing.getTenantId());
        nextJob.setCreatedBy(existing.getCreatedBy());
        nextJob.setUpdatedBy(tenantAccessService.requireCurrentUser().getId());
        nextJob.setFlinkJobId(existing.getFlinkJobId());
        nextJob.setK8sDeploymentName(existing.getK8sDeploymentName());
        nextJob.setCurrentExecutionId(existing.getCurrentExecutionId());
        nextJob.setStatus(existing.getStatus());
        nextJob.setApplicationImage(existing.getApplicationImage());
        if (isUdfJob(nextJob)) {
            // Keep the last published JAR attached while the editable source changes.
            // A new JAR is generated atomically when the next version is published.
            nextJob.setDependencyRefs(existing.getDependencyRefs());
        }
        FlinkCluster cluster = isNonFlinkJob(nextJob)
                ? null
                : flinkClusterService.getRequiredForTenant(nextJob.getClusterId(), existing.getTenantId());
        validateAndNormalizeDefinition(nextJob, cluster);
        nextJob.setPublishStatus(jobVersionService.resolvePublishStatusAfterUpdate(existing, nextJob));
        if (replaceDefinition) {
            var replacement = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<Job>()
                    .eq(Job::getId, id).eq(Job::getTenantId, tenantId);
            replacement.set(nextJob.getJobGroup() == null, Job::getJobGroup, null);
            replacement.set(nextJob.getRuntimeMode() == null, Job::getRuntimeMode, null);
            replacement.set(nextJob.getSubmitType() == null, Job::getSubmitType, null);
            replacement.set(nextJob.getExecutionMode() == null, Job::getExecutionMode, null);
            replacement.set(nextJob.getClusterId() == null, Job::getClusterId, null);
            replacement.set(nextJob.getServerConnectionId() == null, Job::getServerConnectionId, null);
            replacement.set(nextJob.getStarrocksConnectionId() == null, Job::getStarrocksConnectionId, null);
            replacement.set(nextJob.getStarrocksStatementType() == null, Job::getStarrocksStatementType, null);
            replacement.set(nextJob.getStarrocksResultAssertions() == null, Job::getStarrocksResultAssertions, null);
            replacement.set(nextJob.getStarrocksAssertionLogic() == null, Job::getStarrocksAssertionLogic, null);
            replacement.set(nextJob.getContent() == null, Job::getContent, null);
            replacement.set(nextJob.getShellWorkingDirectory() == null, Job::getShellWorkingDirectory, null);
            replacement.set(nextJob.getMainClass() == null, Job::getMainClass, null);
            replacement.set(nextJob.getUdfFunctionName() == null, Job::getUdfFunctionName, null);
            replacement.set(nextJob.getArgs() == null, Job::getArgs, null);
            replacement.set(nextJob.getFlinkConfig() == null, Job::getFlinkConfig, null);
            replacement.set(nextJob.getParallelism() == null, Job::getParallelism, null);
            replacement.set(nextJob.getJobManagerMemory() == null, Job::getJobManagerMemory, null);
            replacement.set(nextJob.getJobManagerCpu() == null, Job::getJobManagerCpu, null);
            replacement.set(nextJob.getTaskManagerMemory() == null, Job::getTaskManagerMemory, null);
            replacement.set(nextJob.getTaskManagerCpu() == null, Job::getTaskManagerCpu, null);
            replacement.set(nextJob.getTaskSlots() == null, Job::getTaskSlots, null);
            replacement.set(nextJob.getJarUri() == null, Job::getJarUri, null);
            replacement.set(nextJob.getDescription() == null, Job::getDescription, null);
            replacement.set(nextJob.getJobTags() == null, Job::getJobTags, null);
            replacement.set(nextJob.getDocUrl() == null, Job::getDocUrl, null);
            replacement.set(nextJob.getAlertRule() == null, Job::getAlertRule, null);
            replacement.set(nextJob.getDependencyRefs() == null, Job::getDependencyRefs, null);
            replacement.set(nextJob.getAlertChannelId() == null, Job::getAlertChannelId, null);
            update(nextJob, replacement);
        } else {
            updateById(nextJob);
        }
        if (!Boolean.TRUE.equals(nextJob.getGenerateLineage()) || !FlinkJobLineageExtractor.supports(nextJob)) {
            jobLineageMapper.deleteForJob(nextJob.getId(), nextJob.getTenantId());
        } else {
            List<PaimonCatalog> catalogs = paimonCatalogMapper.selectList(
                    new LambdaQueryWrapper<PaimonCatalog>().eq(PaimonCatalog::getTenantId, tenantId));
            Map<String, String> sourceTableNamesByKafkaTopic = loadDebeziumSourceTableNames(tenantId);
            rebuildStoredLineage(nextJob, catalogs, sourceTableNamesByKafkaTopic);
        }
    }

    public void validateAndNormalizeDefinition(Job job, FlinkCluster cluster) {
        if (job.getGenerateLineage() == null) {
            job.setGenerateLineage(true);
        }
        JobDefinitionPolicy.normalize(job);
        if ("SQL".equalsIgnoreCase(job.getJobType())
                && systemDefaultsService.isFlinkSqlDropTableBlocked(job.getTenantId())
                && FlinkSqlStatementInspector.containsDropTable(
                        variableService.renderText(job.getContent(), job.getTenantId(), Map.of(), false))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "Flink SQL 包含未注释的 DROP TABLE，当前工作空间不允许保存。请注释或移除该语句。");
        }
        if (isUdfJob(job)) {
            if (!StringUtils.hasText(job.getContent())) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "UDF Java 源码不能为空");
            if (!StringUtils.hasText(job.getMainClass())) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请填写 UDF Java 类全名");
            if (!StringUtils.hasText(job.getUdfFunctionName())) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请填写 SQL 函数名");
            if (cluster == null) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择 Flink 运行时");
            job.setClusterId(cluster.getId());
            if (!job.getMainClass().matches("[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Java 类名必须是完整包名，例如 com.example.MyFunction");
            }
            return;
        }
        if ("SHELL".equalsIgnoreCase(job.getJobType())) {
            if (job.getServerConnectionId() == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业必须绑定目标服务器");
            }
            serverConnectionService.getRequiredForTenant(job.getServerConnectionId(), job.getTenantId());
            validateAlertChannel(job);
            return;
        }
        if ("STARROCKS_SQL".equalsIgnoreCase(job.getJobType())) {
            if (job.getStarrocksConnectionId() == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 作业必须绑定 StarRocks 连接");
            }
            starRocksConnectionService.getRequiredForTenant(job.getStarrocksConnectionId(), job.getTenantId());
            String statementType = StringUtils.hasText(job.getStarrocksStatementType()) ? job.getStarrocksStatementType().trim().toUpperCase() : "QUERY";
            if (!Set.of("QUERY", "COMMAND").contains(statementType)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 类型不合法");
            }
            job.setStarrocksStatementType(statementType);
            job.setStarrocksAssertionLogic("OR".equalsIgnoreCase(job.getStarrocksAssertionLogic()) ? "OR" : "AND");
            StarRocksSchedulerSql.validate(job.getContent(), statementType);
            if ("QUERY".equals(statementType)) {
                validateStarRocksAssertions(job);
            } else {
                job.setStarrocksResultAssertions(null);
            }
            validateAlertChannel(job);
            return;
        }
        JobDefinitionPolicy.validateResourceConfigOwnership(job, objectMapper);
        JobDefinitionPolicy.validateSqlRuntimeModeConsistency(job);
        JobDefinitionPolicy.validateRuntimeCompatibility(job, cluster);
        validateAlertChannel(job);
        dependencyValidator.validate(job, cluster.getFlinkVersion());
    }

    private boolean isNonFlinkJob(Job job) {
        return "SHELL".equalsIgnoreCase(job.getJobType()) || "STARROCKS_SQL".equalsIgnoreCase(job.getJobType());
    }

    private boolean isUdfJob(Job job) {
        return "FLINK_UDF".equalsIgnoreCase(job.getJobType());
    }

    private void validateStarRocksAssertions(Job job) {
        try {
            List<com.rayflow.server.model.request.scheduler.SchedulerResultAssertionRequest> assertions =
                    StringUtils.hasText(job.getStarrocksResultAssertions())
                            ? objectMapper.readValue(job.getStarrocksResultAssertions(), new com.fasterxml.jackson.core.type.TypeReference<>() {})
                            : List.of();
            if (assertions.isEmpty()) {
                job.setStarrocksResultAssertions(null);
                return;
            }
            if (assertions.size() > 20) throw new IllegalArgumentException("最多配置 20 条结果断言");
            for (var assertion : assertions) {
                if (assertion == null || !Set.of("ROW_COUNT", "COLUMN").contains(assertion.getTarget())
                        || !Set.of("EQ", "NE", "GT", "GTE", "LT", "LTE", "IS_NULL", "IS_NOT_NULL").contains(assertion.getOperator())
                        || ("COLUMN".equals(assertion.getTarget()) && !StringUtils.hasText(assertion.getColumn()))
                        || (!Set.of("IS_NULL", "IS_NOT_NULL").contains(assertion.getOperator()) && !StringUtils.hasText(assertion.getExpectedValue()))) {
                    throw new IllegalArgumentException("断言字段不完整或不合法");
                }
            }
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 结果断言无效: " + e.getMessage());
        }
    }

    public void updateJobGroup(Long id, String jobGroup) {
        Job job = getRequired(id);
        lambdaUpdate()
                .eq(Job::getId, job.getId())
                .eq(Job::getTenantId, job.getTenantId())
                .set(Job::getJobGroup, normalizeJobGroup(jobGroup))
                .set(Job::getUpdatedBy, tenantAccessService.requireCurrentUser().getId())
                .setSql("updated_at = CURRENT_TIMESTAMP")
                .update();
    }

    @Transactional
    public void renameJob(Long id, String jobName) {
        Job job = getRequiredForTenantForUpdate(id, tenantAccessService.requireCurrentTenantId());
        job.setJobName(jobName.trim());
        String publishStatus = jobVersionService.resolvePublishStatusAfterUpdate(job, job);
        lambdaUpdate()
                .eq(Job::getId, job.getId())
                .eq(Job::getTenantId, job.getTenantId())
                .set(Job::getJobName, job.getJobName())
                .set(Job::getPublishStatus, publishStatus)
                .set(Job::getUpdatedBy, tenantAccessService.requireCurrentUser().getId())
                .setSql("updated_at = CURRENT_TIMESTAMP")
                .update();
    }

    private Job getRequiredForTenantForUpdate(Long id, Long tenantId) {
        Job job = baseMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantId)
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
        List<Job> jobs = lambdaQuery()
                .select(Job::getId, Job::getJobGroup)
                .eq(Job::getTenantId, tenantId)
                .and(query -> query.eq(Job::getJobGroup, source)
                        .or()
                        .apply("left(job_group, char_length({0}) + 1) = concat({0}, '/')", source))
                .list();
        for (Job job : jobs) {
            String nextGroup = remapJobGroup(job.getJobGroup(), source, target);
            if (nextGroup.length() > 128) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "移动后的目录不能超过 128 字符");
            }
        }
        baseMapper.moveGroup(tenantId, source, target, tenantAccessService.requireCurrentUser().getId());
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

    public List<JobExecution> listExecutions(Long jobId) {
        Job job = getRequired(jobId);
        if ((StringUtils.hasText(job.getFlinkJobId()) || StringUtils.hasText(job.getK8sDeploymentName()))
                && job.getClusterId() != null) {
            syncJobStatus(job);
        }
        int retention = systemDefaultsService.jobExecutionRetention(job.getTenantId());
        List<JobExecution> executions = jobExecutionService.listSummaryByJob(
                job.getId(),
                job.getTenantId(),
                retention
        );
        return jobStatusSyncService.syncActiveExecutions(job, executions, retention);
    }

    public List<JobExecutionResponse> listExecutionResponses(Long jobId) {
        List<JobExecution> executions = listExecutions(jobId);
        Map<Long, String> creatorNames = userDisplayNames(executions.stream()
                .map(JobExecution::getCreatedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        return executions.stream()
                .map(execution -> JobExecutionResponse.from(execution, creatorNames.get(execution.getCreatedBy())))
                .toList();
    }

    public JobExecutionResponse getExecutionResponse(Long jobId, Long executionId) {
        Job job = getRequired(jobId);
        JobExecution execution = jobExecutionService.getDetailByJob(job.getId(), executionId, job.getTenantId());
        if (execution == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业执行记录");
        }
        String creatorName = execution.getCreatedBy() == null
                ? null
                : userDisplayNames(Set.of(execution.getCreatedBy())).get(execution.getCreatedBy());
        return JobExecutionResponse.from(execution, creatorName);
    }

    private Map<Long, String> userDisplayNames(Set<Long> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        return userService.listByIds(userIds).stream()
                .collect(Collectors.toMap(User::getId, JobService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private void validateAlertChannel(Job job) {
        if (job.getAlertChannelId() != null) {
            notificationChannelService.getRequired(job.getAlertChannelId());
        }
    }

}
