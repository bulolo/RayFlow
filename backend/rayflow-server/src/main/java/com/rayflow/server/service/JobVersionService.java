package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.resource.FlinkUdfBuildRequest;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.model.response.job.JobResponse;
import com.rayflow.server.model.response.job.JobVersionDetailResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionImageBuildResponse;
import com.rayflow.server.model.response.job.JobVersionResponse;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class JobVersionService {

    private static final Pattern K8S_SQL_RUNNER_MANAGED_ARGS = Pattern.compile(
            "^\\s*--sql-file\\s+\\S+\\s+--job-name-base64\\s+\\S+\\s+--parallelism\\s+\\S+(?:\\s+--runtime-mode\\s+\\S+)?(?:\\s+|$)");
    private static final Pattern OCI_IMAGE_DIGEST = Pattern.compile("sha256:[a-f0-9]{64}");

    private final JobMapper jobMapper;
    private final JobVersionMapper jobVersionMapper;
    private final JobExecutionMapper jobExecutionMapper;
    private final TenantAccessService tenantAccessService;
    private final SystemDefaultsService systemDefaultsService;
    private final FlinkJobImagePublisher flinkJobImagePublisher;
    private final ImageRegistryConfigService imageRegistryConfigService;
    private final UserService userService;
    private final ObjectMapper objectMapper;
    private final FlinkUdfBuildService flinkUdfBuildService;
    private final VariableService variableService;

    @Transactional
    public JobVersionResponse publishVersion(Long jobId, String remark) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        User currentUser = tenantAccessService.requireCurrentUser();
        Job job = getRequiredForTenantForUpdate(jobId, tenantId);
        JobDefinitionPolicy.normalize(job);
        boolean udf = "FLINK_UDF".equalsIgnoreCase(job.getJobType());
        if ("SQL".equalsIgnoreCase(job.getJobType())
                && systemDefaultsService.isFlinkSqlDropTableBlocked(job.getTenantId())
                && FlinkSqlStatementInspector.containsDropTable(
                        variableService.renderText(job.getContent(), job.getTenantId(), Map.of(), false))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "Flink SQL 包含未注释的 DROP TABLE，当前工作空间不允许发布版本。请注释或移除该语句。");
        }
        if (!udf) {
            JobDefinitionPolicy.validateResourceConfigOwnership(job, objectMapper);
            JobDefinitionPolicy.validateSqlRuntimeModeConsistency(job);
        }
        Integer nextVersionNo = nextVersionNo(job.getId(), job.getTenantId());

        String buildTaskId;
        if (udf) {
            FlinkUdfBuildRequest request = new FlinkUdfBuildRequest();
            request.setClusterId(job.getClusterId());
            request.setUdfName(job.getUdfFunctionName());
            request.setArtifactName("job-" + job.getId());
            request.setUdfVersion("V" + nextVersionNo);
            request.setClassName(job.getMainClass());
            request.setSourceCode(job.getContent());
            var jar = flinkUdfBuildService.build(request);
            job.setDependencyRefs(String.valueOf(jar.getId()));
            buildTaskId = null;
        } else {
            buildTaskId = flinkJobImagePublisher.submitBuild(job, nextVersionNo);
        }
        boolean isK8sBuild = buildTaskId != null;
        if (isK8sBuild && "SQL".equalsIgnoreCase(job.getJobType())) {
            applyK8sPublishedImage(job, null);
        }

        JobVersion version = new JobVersion();
        version.setJobId(job.getId());
        version.setVersionNo(nextVersionNo);
        version.setVersionName("V" + nextVersionNo);
        version.setSnapshotJson(writeSnapshot(JobResponse.from(job)));
        version.setRemark(StringUtils.hasText(remark) ? remark.trim() : "发布作业版本 V" + nextVersionNo);
        version.setImagePublishStatus(isK8sBuild ? PublishStatus.BUILDING.value() : null);
        version.setImageBuildTaskId(buildTaskId);
        version.setTenantId(job.getTenantId());
        version.setCreatedBy(currentUser.getId());
        jobVersionMapper.insert(version);

        job.setPublishStatus(PublishStatus.PUBLISHED.value());
        jobMapper.updateById(job);
        pruneJobVersions(job.getId(), job.getTenantId(), systemDefaultsService.jobVersionRetention(job.getTenantId()));
        return JobVersionResponse.from(version, displayName(currentUser));
    }

    public List<JobVersionResponse> listVersions(Long jobId) {
        Job job = getRequired(jobId);
        int retention = systemDefaultsService.jobVersionRetention(job.getTenantId());
        List<JobVersion> versions = jobVersionMapper.selectList(new LambdaQueryWrapper<JobVersion>()
                        .select(JobVersion::getId, JobVersion::getJobId,
                                JobVersion::getVersionNo, JobVersion::getVersionName,
                                JobVersion::getRemark, JobVersion::getImageUri,
                                JobVersion::getImageDigest, JobVersion::getImagePublishStatus,
                                JobVersion::getImageBuildTaskId,
                                JobVersion::getCreatedBy, JobVersion::getCreatedAt)
                        .eq(JobVersion::getJobId, job.getId())
                        .eq(JobVersion::getTenantId, job.getTenantId())
                        .orderByDesc(JobVersion::getVersionNo)
                        .last("LIMIT " + retention));
        Map<Long, String> creatorNames = creatorNames(versions.stream()
                .map(JobVersion::getCreatedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        Long currentRunningVersionId = currentRunningVersionId(job);
        return versions.stream()
                .map(version -> JobVersionResponse.from(
                        version,
                        creatorNames.get(version.getCreatedBy()),
                        Objects.equals(version.getId(), currentRunningVersionId)))
                .toList();
    }

    public JobVersionDetailResponse getVersionDetail(Long jobId, Long versionId) {
        Job job = getRequired(jobId);
        JobVersion version = getVersionRequired(job.getId(), versionId, job.getTenantId());
        Job snapshot = readSnapshot(version, job);
        return JobVersionDetailResponse.from(
                version,
                creatorName(version.getCreatedBy()),
                Objects.equals(version.getId(), currentRunningVersionId(job)),
                JobResponse.from(snapshot));
    }

    public FlinkJobVersionImageBuildResponse getVersionImageBuild(Long jobId, Long versionId) {
        Job job = getRequired(jobId);
        JobVersion version = jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                .select(JobVersion::getId, JobVersion::getVersionNo,
                        JobVersion::getVersionName, JobVersion::getImageUri,
                        JobVersion::getImageDigest, JobVersion::getImagePublishStatus,
                        JobVersion::getImagePublishLog, JobVersion::getImageBuildTaskId)
                .eq(JobVersion::getId, versionId)
                .eq(JobVersion::getJobId, job.getId())
                .eq(JobVersion::getTenantId, job.getTenantId())
                .last("LIMIT 1"));
        if (version == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业版本");
        }
        return FlinkJobVersionImageBuildResponse.from(version);
    }

    private Long currentRunningVersionId(Job job) {
        if (job == null || job.getCurrentExecutionId() == null || !JobStatus.isActive(job.getStatus())) {
            return null;
        }
        JobExecution execution = jobExecutionMapper.selectOne(new LambdaQueryWrapper<JobExecution>()
                .select(JobExecution::getVersionId)
                .eq(JobExecution::getId, job.getCurrentExecutionId())
                .eq(JobExecution::getJobId, job.getId())
                .eq(JobExecution::getTenantId, job.getTenantId())
                .in(
                        JobExecution::getStatus,
                        FlinkExecutionStatus.SUBMITTING.value(),
                        FlinkExecutionStatus.RUNNING.value(),
                        FlinkExecutionStatus.RESTARTING.value())
                .last("LIMIT 1"));
        return execution == null ? null : execution.getVersionId();
    }

    public JobVersionResponse retryVersionImageBuild(Long jobId, Long versionId) {
        Job job = getRequired(jobId);
        JobVersion version = jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getId, versionId)
                .eq(JobVersion::getJobId, job.getId())
                .eq(JobVersion::getTenantId, job.getTenantId())
                .last("LIMIT 1"));
        if (version == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业版本");
        }
        if (!PublishStatus.FAILED.value().equalsIgnoreCase(version.getImagePublishStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只有镜像构建失败的版本才能重试");
        }
        Job snapshot = readSnapshot(version, job);
        String buildTaskId = flinkJobImagePublisher.submitBuild(snapshot, version.getVersionNo());
        if (!StringUtils.hasText(buildTaskId)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前版本不是 K8s Application 镜像发布版本，无法重试构建");
        }
        version.setImagePublishStatus(PublishStatus.BUILDING.value());
        version.setImageBuildTaskId(buildTaskId);
        version.setImageUri(null);
        version.setImageDigest(null);
        version.setUpdatedAt(LocalDateTime.now());
        jobVersionMapper.updateById(version);
        return JobVersionResponse.from(version, creatorName(version.getCreatedBy()));
    }

    @Transactional
    public void deleteVersion(Long jobId, Long versionId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Job job = getRequiredForTenantForUpdate(jobId, tenantId);
        JobVersion version = jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getId, versionId)
                .eq(JobVersion::getJobId, job.getId())
                .eq(JobVersion::getTenantId, job.getTenantId())
                .last("LIMIT 1 FOR UPDATE"));
        if (version == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业版本");
        }
        if (PublishStatus.BUILDING.value().equalsIgnoreCase(version.getImagePublishStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "镜像构建中，不能删除版本，请等待构建结束后再删除");
        }
        if (Objects.equals(version.getId(), currentRunningVersionId(job))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前版本正在运行，停止作业后才能删除");
        }
        if (jobVersionMapper.selectActiveExecutionVersionIds(job.getId(), job.getTenantId()).contains(version.getId())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仍有运行中的执行使用该版本，任务结束后才能删除");
        }

        JobVersion latest = latestVersion(job.getId(), job.getTenantId());
        boolean deletingLatest = latest != null && latest.getId().equals(version.getId());
        cleanupVersionImageIfUnreferenced(version, job.getTenantId());
        jobVersionMapper.delete(new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getId, version.getId())
                .eq(JobVersion::getJobId, job.getId())
                .eq(JobVersion::getTenantId, job.getTenantId()));

        if (deletingLatest) {
            reconcileJobAfterLatestVersionDeleted(job);
        }
        pruneJobVersions(job.getId(), job.getTenantId(), systemDefaultsService.jobVersionRetention(job.getTenantId()));
    }

    public void markVersionImagePublished(JobVersion version, String imageUri, String imageDigest, String imagePublishLog) {
        if (version == null || !StringUtils.hasText(imageUri)) {
            return;
        }
        version = jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getId, version.getId())
                .eq(JobVersion::getJobId, version.getJobId())
                .eq(JobVersion::getTenantId, version.getTenantId())
                .last("LIMIT 1"));
        if (version == null) {
            return;
        }
        Job job = jobMapper.selectById(version.getJobId());
        if (job == null) {
            return;
        }
        Job snapshot = readSnapshot(version, job);
        applyK8sPublishedImage(snapshot, immutableImageReference(imageUri, imageDigest));
        version.setImageUri(imageUri);
        version.setImageDigest(imageDigest);
        version.setImagePublishLog(imagePublishLog);
        version.setSnapshotJson(writeSnapshot(JobResponse.from(snapshot)));
        jobVersionMapper.updateById(version);

        JobVersion latest = latestVersion(job.getId(), job.getTenantId());
        if (latest != null && latest.getId().equals(version.getId()) && PublishStatus.PUBLISHED.value().equalsIgnoreCase(job.getPublishStatus())) {
            var update = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<Job>()
                    .eq(Job::getId, job.getId())
                    .eq(Job::getTenantId, job.getTenantId())
                    .eq(Job::getPublishStatus, PublishStatus.PUBLISHED.value())
                    .set(Job::getApplicationImage, snapshot.getApplicationImage());
            if ("SQL".equalsIgnoreCase(snapshot.getJobType())) {
                update.set(Job::getJarUri, snapshot.getJarUri())
                        .set(Job::getMainClass, snapshot.getMainClass())
                        .set(Job::getArgs, snapshot.getArgs());
            }
            jobMapper.update(null, update);
        }
        log.info("K8s application image published: jobId={}, versionId={}, image={}", job.getId(), version.getId(), imageUri);
    }

    static String immutableImageReference(String imageUri, String imageDigest) {
        if (!StringUtils.hasText(imageUri) || !StringUtils.hasText(imageDigest)) {
            return imageUri;
        }
        String digest = imageDigest.trim();
        int digestSeparator = digest.lastIndexOf('@');
        if (digestSeparator >= 0) {
            digest = digest.substring(digestSeparator + 1);
        }
        if (!OCI_IMAGE_DIGEST.matcher(digest).matches()) {
            log.warn("Worker returned an invalid OCI image digest; using unique image tag instead: {}", digest);
            return imageUri;
        }
        String repository = imageUri.trim().split("@", 2)[0];
        int lastSlash = repository.lastIndexOf('/');
        int tagSeparator = repository.lastIndexOf(':');
        if (tagSeparator > lastSlash) {
            repository = repository.substring(0, tagSeparator);
        }
        return repository + "@" + digest;
    }

    public JobVersion latestVersionRequired(Long jobId, Long tenantId) {
        JobVersion version = latestVersion(jobId, tenantId);
        if (version == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业还没有发布版本，请先发布后再运行");
        }
        return version;
    }

    public JobVersion getVersionRequired(Long jobId, Long versionId, Long tenantId) {
        JobVersion version = jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getId, versionId)
                .eq(JobVersion::getJobId, jobId)
                .eq(JobVersion::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (version == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业版本");
        }
        return version;
    }

    public String resolvePublishStatusAfterUpdate(Job existing, Job nextJob) {
        JobVersion latest = latestVersion(existing.getId(), existing.getTenantId());
        if (latest == null) {
            return PublishStatus.UNPUBLISHED.value();
        }
        return samePublishDefinition(nextJob, readSnapshot(latest, existing))
                ? PublishStatus.PUBLISHED.value()
                : PublishStatus.OUTDATED.value();
    }

    public void pruneByRetention(Long jobId, Long tenantId) {
        pruneJobVersions(jobId, tenantId, systemDefaultsService.jobVersionRetention(tenantId));
    }

    public Job readSnapshot(JobVersion version, Job currentJob) {
        try {
            JobResponse snapshot = objectMapper.readValue(version.getSnapshotJson(), JobResponse.class);
            Job job = new Job();
            job.setId(currentJob.getId());
            job.setJobName(snapshot.getJobName());
            job.setJobGroup(snapshot.getJobGroup());
            job.setJobType(snapshot.getJobType());
            job.setRuntimeMode(snapshot.getRuntimeMode());
            job.setSubmitType(snapshot.getSubmitType());
            job.setExecutionMode(snapshot.getExecutionMode());
            job.setClusterId(snapshot.getClusterId());
            job.setServerConnectionId(snapshot.getServerConnectionId());
            job.setStarrocksConnectionId(snapshot.getStarrocksConnectionId());
            job.setDataSourceConnectionId(snapshot.getDataSourceConnectionId());
            job.setDatabaseSqlStatementType(snapshot.getDatabaseSqlStatementType());
            job.setDatabaseSqlResultAssertions(snapshot.getDatabaseSqlResultAssertions());
            job.setDatabaseSqlAssertionLogic(snapshot.getDatabaseSqlAssertionLogic());
            job.setAlertChannelId(snapshot.getAlertChannelId());
            job.setAlertRule(snapshot.getAlertRule());
            job.setAlertRecipients(snapshot.getAlertRecipients());
            job.setFlinkJobId(currentJob.getFlinkJobId());
            job.setK8sDeploymentName(currentJob.getK8sDeploymentName());
            job.setCurrentExecutionId(currentJob.getCurrentExecutionId());
            job.setStatus(currentJob.getStatus());
            job.setPublishStatus(currentJob.getPublishStatus());
            job.setContent(snapshot.getContent());
            job.setGenerateLineage(snapshot.getGenerateLineage() == null || snapshot.getGenerateLineage());
            job.setShellWorkingDirectory(snapshot.getShellWorkingDirectory());
            job.setMainClass(snapshot.getMainClass());
            job.setArgs(snapshot.getArgs());
            job.setFlinkConfig(snapshot.getFlinkConfig());
            job.setParallelism(snapshot.getParallelism());
            job.setJobManagerMemory(snapshot.getJobManagerMemory());
            job.setJobManagerCpu(snapshot.getJobManagerCpu());
            job.setTaskManagerMemory(snapshot.getTaskManagerMemory());
            job.setTaskManagerCpu(snapshot.getTaskManagerCpu());
            job.setTaskSlots(snapshot.getTaskSlots());
            job.setSavepointPath(snapshot.getSavepointPath());
            job.setApplicationImage(snapshot.getApplicationImage());
            job.setJarUri(snapshot.getJarUri());
            job.setDependencyRefs(snapshot.getDependencyRefs());
            job.setUdfFunctionName(snapshot.getUdfFunctionName());
            job.setDescription(snapshot.getDescription());
            job.setJobTags(snapshot.getJobTags());
            job.setDocUrl(snapshot.getDocUrl());
            job.setTenantId(currentJob.getTenantId());
            job.setCreatedBy(currentJob.getCreatedBy());
            job.setCreatedAt(currentJob.getCreatedAt());
            job.setUpdatedAt(currentJob.getUpdatedAt());
            job.setDeleted(currentJob.getDeleted());
            return job;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业版本快照解析失败");
        }
    }

    public static void applyK8sPublishedImage(Job job, String imageUri) {
        if (StringUtils.hasText(imageUri)) {
            job.setApplicationImage(imageUri);
        }
        if ("SQL".equalsIgnoreCase(job.getJobType())) {
            job.setJarUri(FlinkJobImagePublisher.SQL_RUNNER_JAR_URI);
            job.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
            job.setArgs(buildK8sSqlRunnerArgs(job));
        }
    }

    public static String buildK8sSqlRunnerArgs(Job job) {
        String jobNameBase64 = Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(job.getJobName().getBytes(StandardCharsets.UTF_8));
        String args = "--sql-file " + FlinkJobImagePublisher.SQL_FILE_PATH
                + " --job-name-base64 " + jobNameBase64
                + " --parallelism " + (job.getParallelism() == null ? 1 : job.getParallelism())
                + " --runtime-mode " + ("BATCH".equalsIgnoreCase(job.getRuntimeMode()) ? "BATCH" : "STREAMING");
        String customArgs = portableSqlArgs(job.getArgs());
        return StringUtils.hasText(customArgs) ? args + " " + customArgs : args;
    }

    static String portableSqlArgs(String args) {
        if (!StringUtils.hasText(args)) {
            return null;
        }
        String portable = K8S_SQL_RUNNER_MANAGED_ARGS.matcher(args).replaceFirst("").trim();
        return StringUtils.hasText(portable) ? portable : null;
    }

    private Job getRequired(Long id) {
        Job job = jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private Job getRequiredForTenantForUpdate(Long id, Long tenantId) {
        Job job = jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantId)
                .last("LIMIT 1 FOR UPDATE"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private void pruneJobVersions(Long jobId, Long tenantId, int retention) {
        Set<Long> retainedIds = new LinkedHashSet<>(jobVersionMapper.selectList(new LambdaQueryWrapper<JobVersion>()
                        .select(JobVersion::getId)
                        .eq(JobVersion::getJobId, jobId)
                        .eq(JobVersion::getTenantId, tenantId)
                        .orderByDesc(JobVersion::getVersionNo)
                        .last("LIMIT " + Math.max(1, retention)))
                .stream()
                .map(JobVersion::getId)
                .toList());
        Job job = jobMapper.selectById(jobId);
        if (job != null && Objects.equals(job.getTenantId(), tenantId)) {
            Long runningVersionId = currentRunningVersionId(job);
            if (runningVersionId != null) {
                retainedIds.add(runningVersionId);
            }
        }
        retainedIds.addAll(jobVersionMapper.selectActiveExecutionVersionIds(jobId, tenantId));
        LambdaQueryWrapper<JobVersion> query = new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getJobId, jobId)
                .eq(JobVersion::getTenantId, tenantId)
                .and(wrapper -> wrapper.ne(JobVersion::getImagePublishStatus, PublishStatus.BUILDING.value())
                        .or()
                        .isNull(JobVersion::getImagePublishStatus));
        if (!retainedIds.isEmpty()) {
            query.notIn(JobVersion::getId, retainedIds);
        }
        // Keep a non-null column in the projection. MyBatis maps a row whose selected
        // nullable image fields are both null to a null list element.
        jobVersionMapper.delete(query);
        List<JobVersion> deletedUnreferencedVersions = jobVersionMapper.selectDeletedUnreferencedVersions(jobId, tenantId);
        Set<Long> prunedVersionIds = deletedUnreferencedVersions.stream()
                .filter(version -> cleanupVersionImageIfUnreferenced(version, tenantId))
                .map(JobVersion::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (!prunedVersionIds.isEmpty()) {
            jobVersionMapper.hardDeleteByIds(
                    tenantId,
                    jobId,
                    prunedVersionIds);
        }
    }

    private boolean cleanupVersionImageIfUnreferenced(JobVersion version, Long tenantId) {
        if (!StringUtils.hasText(version.getImageUri())) {
            return true;
        }
        if (jobVersionMapper.countActiveImageReferencesExcludingVersion(
                version.getId(), version.getImageUri(), version.getImageDigest()) > 0) {
            return true;
        }
        try {
            imageRegistryConfigService.deletePublishedImageOrThrow(
                    tenantId, version.getImageUri(), version.getImageDigest());
            return true;
        } catch (RuntimeException e) {
            log.warn("Retaining deleted version metadata because image cleanup failed: versionId={}, image={}, error={}",
                    version.getId(), version.getImageUri(), e.getMessage());
            return false;
        }
    }

    private void reconcileJobAfterLatestVersionDeleted(Job job) {
        JobVersion latest = latestVersion(job.getId(), job.getTenantId());
        if (latest == null) {
            job.setPublishStatus(PublishStatus.UNPUBLISHED.value());
            if (FlinkK8sMode.isApplication(job)) {
                job.setApplicationImage(null);
            }
            jobMapper.updateById(job);
            return;
        }

        Job snapshot = readSnapshot(latest, job);
        if (FlinkK8sMode.isApplication(job)) {
            if (PublishStatus.PUBLISHED.value().equalsIgnoreCase(latest.getImagePublishStatus())
                    && StringUtils.hasText(latest.getImageUri())) {
                applyK8sPublishedImage(job, immutableImageReference(
                        latest.getImageUri(), latest.getImageDigest()));
            } else {
                job.setApplicationImage(null);
                applyK8sPublishedImage(job, null);
            }
        }
        job.setPublishStatus(samePublishDefinition(job, snapshot)
                ? PublishStatus.PUBLISHED.value()
                : PublishStatus.OUTDATED.value());
        jobMapper.updateById(job);
    }

    private Integer nextVersionNo(Long jobId, Long tenantId) {
        JobVersion latest = latestVersion(jobId, tenantId);
        return latest == null ? 1 : latest.getVersionNo() + 1;
    }

    private String writeSnapshot(JobResponse job) {
        try {
            return objectMapper.writeValueAsString(job);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业版本快照序列化失败");
        }
    }

    private String creatorName(Long userId) {
        if (userId == null) {
            return null;
        }
        User user = userService.getById(userId);
        return user == null ? null : displayName(user);
    }

    private Map<Long, String> creatorNames(Set<Long> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        return userService.listByIds(userIds).stream()
                .collect(Collectors.toMap(User::getId, JobVersionService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private JobVersion latestVersion(Long jobId, Long tenantId) {
        return jobVersionMapper.selectOne(new LambdaQueryWrapper<JobVersion>()
                .eq(JobVersion::getJobId, jobId)
                .eq(JobVersion::getTenantId, tenantId)
                .orderByDesc(JobVersion::getVersionNo)
                .last("LIMIT 1"));
    }

    static boolean samePublishDefinition(Job current, Job snapshot) {
        return Objects.equals(current.getJobName(), snapshot.getJobName())
                && Objects.equals(current.getJobType(), snapshot.getJobType())
                && Objects.equals(current.getRuntimeMode(), snapshot.getRuntimeMode())
                && Objects.equals(current.getSubmitType(), snapshot.getSubmitType())
                && Objects.equals(current.getExecutionMode(), snapshot.getExecutionMode())
                && Objects.equals(current.getClusterId(), snapshot.getClusterId())
                && Objects.equals(current.getServerConnectionId(), snapshot.getServerConnectionId())
                && Objects.equals(current.getStarrocksConnectionId(), snapshot.getStarrocksConnectionId())
                && Objects.equals(current.getDataSourceConnectionId(), snapshot.getDataSourceConnectionId())
                && Objects.equals(current.getDatabaseSqlStatementType(), snapshot.getDatabaseSqlStatementType())
                && Objects.equals(current.getDatabaseSqlResultAssertions(), snapshot.getDatabaseSqlResultAssertions())
                && Objects.equals(current.getDatabaseSqlAssertionLogic(), snapshot.getDatabaseSqlAssertionLogic())
                && Objects.equals(current.getAlertChannelId(), snapshot.getAlertChannelId())
                && Objects.equals(current.getAlertRule(), snapshot.getAlertRule())
                && Set.copyOf(JobAlertRecipients.parse(current.getAlertRecipients())).equals(Set.copyOf(JobAlertRecipients.parse(snapshot.getAlertRecipients())))
                && Objects.equals(current.getContent(), snapshot.getContent())
                && Objects.equals(current.getUdfFunctionName(), snapshot.getUdfFunctionName())
                && Objects.equals(current.getShellWorkingDirectory(), snapshot.getShellWorkingDirectory())
                && Objects.equals(current.getMainClass(), snapshot.getMainClass())
                && Objects.equals(current.getArgs(), snapshot.getArgs())
                && Objects.equals(current.getFlinkConfig(), snapshot.getFlinkConfig())
                && Objects.equals(current.getParallelism(), snapshot.getParallelism())
                && Objects.equals(current.getJobManagerMemory(), snapshot.getJobManagerMemory())
                && Objects.equals(current.getJobManagerCpu(), snapshot.getJobManagerCpu())
                && Objects.equals(current.getTaskManagerMemory(), snapshot.getTaskManagerMemory())
                && Objects.equals(current.getTaskManagerCpu(), snapshot.getTaskManagerCpu())
                && Objects.equals(current.getTaskSlots(), snapshot.getTaskSlots())
                && Objects.equals(current.getApplicationImage(), snapshot.getApplicationImage())
                && Objects.equals(current.getJarUri(), snapshot.getJarUri())
                && Objects.equals(current.getDependencyRefs(), snapshot.getDependencyRefs());
    }
}
