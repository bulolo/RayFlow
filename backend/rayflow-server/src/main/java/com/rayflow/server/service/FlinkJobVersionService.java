package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobExecutionMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionDetailResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionImageBuildResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionResponse;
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
public class FlinkJobVersionService {

    private static final Pattern K8S_SQL_RUNNER_MANAGED_ARGS = Pattern.compile(
            "^\\s*--sql-file\\s+\\S+\\s+--job-name-base64\\s+\\S+\\s+--parallelism\\s+\\S+(?:\\s+--runtime-mode\\s+\\S+)?(?:\\s+|$)");
    private static final Pattern OCI_IMAGE_DIGEST = Pattern.compile("sha256:[a-f0-9]{64}");

    private final FlinkJobMapper flinkJobMapper;
    private final FlinkJobVersionMapper flinkJobVersionMapper;
    private final FlinkJobExecutionMapper flinkJobExecutionMapper;
    private final TenantAccessService tenantAccessService;
    private final SystemDefaultsService systemDefaultsService;
    private final FlinkJobImagePublisher flinkJobImagePublisher;
    private final ImageRegistryConfigService imageRegistryConfigService;
    private final UserService userService;
    private final ObjectMapper objectMapper;

    @Transactional
    public FlinkJobVersionResponse publishVersion(Long jobId, String remark) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        User currentUser = tenantAccessService.requireCurrentUser();
        FlinkJob job = getRequiredForTenantForUpdate(jobId, tenantId);
        FlinkJobDefinitionPolicy.normalize(job);
        FlinkJobDefinitionPolicy.validateResourceConfigOwnership(job, objectMapper);
        FlinkJobDefinitionPolicy.validateSqlRuntimeModeConsistency(job);
        Integer nextVersionNo = nextVersionNo(job.getId(), job.getTenantId());

        String buildTaskId = flinkJobImagePublisher.submitBuild(job, nextVersionNo);
        boolean isK8sBuild = buildTaskId != null;
        if (isK8sBuild && "SQL".equalsIgnoreCase(job.getJobType())) {
            applyK8sPublishedImage(job, null);
        }

        FlinkJobVersion version = new FlinkJobVersion();
        version.setJobId(job.getId());
        version.setVersionNo(nextVersionNo);
        version.setVersionName("V" + nextVersionNo);
        version.setSnapshotJson(writeSnapshot(FlinkJobResponse.from(job)));
        version.setRemark(StringUtils.hasText(remark) ? remark.trim() : "发布作业版本 V" + nextVersionNo);
        version.setImagePublishStatus(isK8sBuild ? PublishStatus.BUILDING.value() : null);
        version.setImageBuildTaskId(buildTaskId);
        version.setTenantId(job.getTenantId());
        version.setProjectId(job.getProjectId());
        version.setCreatedBy(currentUser.getId());
        flinkJobVersionMapper.insert(version);

        job.setPublishStatus(PublishStatus.PUBLISHED.value());
        flinkJobMapper.updateById(job);
        pruneJobVersions(job.getId(), job.getTenantId(), systemDefaultsService.jobVersionRetention(job.getTenantId()));
        return FlinkJobVersionResponse.from(version, displayName(currentUser));
    }

    public List<FlinkJobVersionResponse> listVersions(Long jobId) {
        FlinkJob job = getRequired(jobId);
        int retention = systemDefaultsService.jobVersionRetention(job.getTenantId());
        List<FlinkJobVersion> versions = flinkJobVersionMapper.selectList(new LambdaQueryWrapper<FlinkJobVersion>()
                        .select(FlinkJobVersion::getId, FlinkJobVersion::getJobId,
                                FlinkJobVersion::getVersionNo, FlinkJobVersion::getVersionName,
                                FlinkJobVersion::getRemark, FlinkJobVersion::getImageUri,
                                FlinkJobVersion::getImageDigest, FlinkJobVersion::getImagePublishStatus,
                                FlinkJobVersion::getImageBuildTaskId,
                                FlinkJobVersion::getCreatedBy, FlinkJobVersion::getCreatedAt)
                        .eq(FlinkJobVersion::getJobId, job.getId())
                        .eq(FlinkJobVersion::getTenantId, job.getTenantId())
                        .orderByDesc(FlinkJobVersion::getVersionNo)
                        .last("LIMIT " + retention));
        Map<Long, String> creatorNames = creatorNames(versions.stream()
                .map(FlinkJobVersion::getCreatedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        Long currentRunningVersionId = currentRunningVersionId(job);
        return versions.stream()
                .map(version -> FlinkJobVersionResponse.from(
                        version,
                        creatorNames.get(version.getCreatedBy()),
                        Objects.equals(version.getId(), currentRunningVersionId)))
                .toList();
    }

    public FlinkJobVersionDetailResponse getVersionDetail(Long jobId, Long versionId) {
        FlinkJob job = getRequired(jobId);
        FlinkJobVersion version = getVersionRequired(job.getId(), versionId, job.getTenantId());
        FlinkJob snapshot = readSnapshot(version, job);
        return FlinkJobVersionDetailResponse.from(
                version,
                creatorName(version.getCreatedBy()),
                Objects.equals(version.getId(), currentRunningVersionId(job)),
                FlinkJobResponse.from(snapshot));
    }

    public FlinkJobVersionImageBuildResponse getVersionImageBuild(Long jobId, Long versionId) {
        FlinkJob job = getRequired(jobId);
        FlinkJobVersion version = flinkJobVersionMapper.selectOne(new LambdaQueryWrapper<FlinkJobVersion>()
                .select(FlinkJobVersion::getId, FlinkJobVersion::getVersionNo,
                        FlinkJobVersion::getVersionName, FlinkJobVersion::getImageUri,
                        FlinkJobVersion::getImageDigest, FlinkJobVersion::getImagePublishStatus,
                        FlinkJobVersion::getImagePublishLog, FlinkJobVersion::getImageBuildTaskId)
                .eq(FlinkJobVersion::getId, versionId)
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId())
                .last("LIMIT 1"));
        if (version == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业版本");
        }
        return FlinkJobVersionImageBuildResponse.from(version);
    }

    private Long currentRunningVersionId(FlinkJob job) {
        if (job == null || job.getCurrentExecutionId() == null || !FlinkJobStatus.isActive(job.getStatus())) {
            return null;
        }
        FlinkJobExecution execution = flinkJobExecutionMapper.selectOne(new LambdaQueryWrapper<FlinkJobExecution>()
                .select(FlinkJobExecution::getVersionId)
                .eq(FlinkJobExecution::getId, job.getCurrentExecutionId())
                .eq(FlinkJobExecution::getJobId, job.getId())
                .eq(FlinkJobExecution::getTenantId, job.getTenantId())
                .in(
                        FlinkJobExecution::getStatus,
                        FlinkExecutionStatus.SUBMITTING.value(),
                        FlinkExecutionStatus.RUNNING.value(),
                        FlinkExecutionStatus.RESTARTING.value())
                .last("LIMIT 1"));
        return execution == null ? null : execution.getVersionId();
    }

    public FlinkJobVersionResponse retryVersionImageBuild(Long jobId, Long versionId) {
        FlinkJob job = getRequired(jobId);
        FlinkJobVersion version = flinkJobVersionMapper.selectOne(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getId, versionId)
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId())
                .last("LIMIT 1"));
        if (version == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业版本");
        }
        if (!PublishStatus.FAILED.value().equalsIgnoreCase(version.getImagePublishStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只有镜像构建失败的版本才能重试");
        }
        FlinkJob snapshot = readSnapshot(version, job);
        String buildTaskId = flinkJobImagePublisher.submitBuild(snapshot, version.getVersionNo());
        if (!StringUtils.hasText(buildTaskId)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前版本不是 K8s Application 镜像发布版本，无法重试构建");
        }
        version.setImagePublishStatus(PublishStatus.BUILDING.value());
        version.setImageBuildTaskId(buildTaskId);
        version.setImageUri(null);
        version.setImageDigest(null);
        version.setUpdatedAt(LocalDateTime.now());
        flinkJobVersionMapper.updateById(version);
        return FlinkJobVersionResponse.from(version, creatorName(version.getCreatedBy()));
    }

    @Transactional
    public void deleteVersion(Long jobId, Long versionId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJob job = getRequiredForTenantForUpdate(jobId, tenantId);
        FlinkJobVersion version = flinkJobVersionMapper.selectOne(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getId, versionId)
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId())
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

        FlinkJobVersion latest = latestVersion(job.getId(), job.getTenantId());
        boolean deletingLatest = latest != null && latest.getId().equals(version.getId());
        imageRegistryConfigService.deletePublishedImage(job.getTenantId(), version.getImageUri(), version.getImageDigest());
        flinkJobVersionMapper.delete(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getId, version.getId())
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId()));

        if (deletingLatest) {
            reconcileJobAfterLatestVersionDeleted(job);
        }
    }

    public void markVersionImagePublished(FlinkJobVersion version, String imageUri, String imageDigest, String imagePublishLog) {
        if (version == null || !StringUtils.hasText(imageUri)) {
            return;
        }
        version = flinkJobVersionMapper.selectOne(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getId, version.getId())
                .eq(FlinkJobVersion::getJobId, version.getJobId())
                .eq(FlinkJobVersion::getTenantId, version.getTenantId())
                .last("LIMIT 1"));
        if (version == null) {
            return;
        }
        FlinkJob job = flinkJobMapper.selectById(version.getJobId());
        if (job == null) {
            return;
        }
        FlinkJob snapshot = readSnapshot(version, job);
        applyK8sPublishedImage(snapshot, immutableImageReference(imageUri, imageDigest));
        version.setImageUri(imageUri);
        version.setImageDigest(imageDigest);
        version.setImagePublishLog(imagePublishLog);
        version.setSnapshotJson(writeSnapshot(FlinkJobResponse.from(snapshot)));
        flinkJobVersionMapper.updateById(version);

        FlinkJobVersion latest = latestVersion(job.getId(), job.getTenantId());
        if (latest != null && latest.getId().equals(version.getId()) && PublishStatus.PUBLISHED.value().equalsIgnoreCase(job.getPublishStatus())) {
            var update = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<FlinkJob>()
                    .eq(FlinkJob::getId, job.getId())
                    .eq(FlinkJob::getTenantId, job.getTenantId())
                    .eq(FlinkJob::getPublishStatus, PublishStatus.PUBLISHED.value())
                    .set(FlinkJob::getApplicationImage, snapshot.getApplicationImage());
            if ("SQL".equalsIgnoreCase(snapshot.getJobType())) {
                update.set(FlinkJob::getJarUri, snapshot.getJarUri())
                        .set(FlinkJob::getMainClass, snapshot.getMainClass())
                        .set(FlinkJob::getArgs, snapshot.getArgs());
            }
            flinkJobMapper.update(null, update);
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

    public FlinkJobVersion latestVersionRequired(Long jobId, Long tenantId) {
        FlinkJobVersion version = latestVersion(jobId, tenantId);
        if (version == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业还没有发布版本，请先发布后再运行");
        }
        return version;
    }

    public FlinkJobVersion getVersionRequired(Long jobId, Long versionId, Long tenantId) {
        FlinkJobVersion version = flinkJobVersionMapper.selectOne(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getId, versionId)
                .eq(FlinkJobVersion::getJobId, jobId)
                .eq(FlinkJobVersion::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (version == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业版本");
        }
        return version;
    }

    public String resolvePublishStatusAfterUpdate(FlinkJob existing, FlinkJob nextJob) {
        FlinkJobVersion latest = latestVersion(existing.getId(), existing.getTenantId());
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

    public FlinkJob readSnapshot(FlinkJobVersion version, FlinkJob currentJob) {
        try {
            FlinkJobResponse snapshot = objectMapper.readValue(version.getSnapshotJson(), FlinkJobResponse.class);
            FlinkJob job = new FlinkJob();
            job.setId(currentJob.getId());
            job.setJobName(snapshot.getJobName());
            job.setJobGroup(snapshot.getJobGroup());
            job.setJobType(snapshot.getJobType());
            job.setRuntimeMode(snapshot.getRuntimeMode());
            job.setSubmitType(snapshot.getSubmitType());
            job.setExecutionMode(snapshot.getExecutionMode());
            job.setClusterId(snapshot.getClusterId());
            job.setServerConnectionId(snapshot.getServerConnectionId());
            job.setAlertChannelId(snapshot.getAlertChannelId());
            job.setAlertRule(snapshot.getAlertRule());
            job.setFlinkJobId(currentJob.getFlinkJobId());
            job.setK8sDeploymentName(currentJob.getK8sDeploymentName());
            job.setCurrentExecutionId(currentJob.getCurrentExecutionId());
            job.setStatus(currentJob.getStatus());
            job.setPublishStatus(currentJob.getPublishStatus());
            job.setContent(snapshot.getContent());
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
            job.setDescription(snapshot.getDescription());
            job.setJobTags(snapshot.getJobTags());
            job.setDocUrl(snapshot.getDocUrl());
            job.setTenantId(currentJob.getTenantId());
            job.setProjectId(currentJob.getProjectId());
            job.setCreatedBy(currentJob.getCreatedBy());
            job.setCreatedAt(currentJob.getCreatedAt());
            job.setUpdatedAt(currentJob.getUpdatedAt());
            job.setDeleted(currentJob.getDeleted());
            return job;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业版本快照解析失败");
        }
    }

    public static void applyK8sPublishedImage(FlinkJob job, String imageUri) {
        if (StringUtils.hasText(imageUri)) {
            job.setApplicationImage(imageUri);
        }
        if ("SQL".equalsIgnoreCase(job.getJobType())) {
            job.setJarUri(FlinkJobImagePublisher.SQL_RUNNER_JAR_URI);
            job.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
            job.setArgs(buildK8sSqlRunnerArgs(job));
        }
    }

    public static String buildK8sSqlRunnerArgs(FlinkJob job) {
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

    private void pruneJobVersions(Long jobId, Long tenantId, int retention) {
        Set<Long> retainedIds = new LinkedHashSet<>(flinkJobVersionMapper.selectList(new LambdaQueryWrapper<FlinkJobVersion>()
                        .select(FlinkJobVersion::getId)
                        .eq(FlinkJobVersion::getJobId, jobId)
                        .eq(FlinkJobVersion::getTenantId, tenantId)
                        .orderByDesc(FlinkJobVersion::getVersionNo)
                        .last("LIMIT " + Math.max(1, retention)))
                .stream()
                .map(FlinkJobVersion::getId)
                .toList());
        FlinkJob job = flinkJobMapper.selectById(jobId);
        if (job != null && Objects.equals(job.getTenantId(), tenantId)) {
            Long runningVersionId = currentRunningVersionId(job);
            if (runningVersionId != null) {
                retainedIds.add(runningVersionId);
            }
        }
        LambdaQueryWrapper<FlinkJobVersion> query = new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getJobId, jobId)
                .eq(FlinkJobVersion::getTenantId, tenantId)
                .and(wrapper -> wrapper.ne(FlinkJobVersion::getImagePublishStatus, PublishStatus.BUILDING.value())
                        .or()
                        .isNull(FlinkJobVersion::getImagePublishStatus));
        if (!retainedIds.isEmpty()) {
            query.notIn(FlinkJobVersion::getId, retainedIds);
        }
        // Keep a non-null column in the projection. MyBatis maps a row whose selected
        // nullable image fields are both null to a null list element.
        List<FlinkJobVersion> prunedVersions = flinkJobVersionMapper.selectList(query.clone()
                .select(FlinkJobVersion::getId, FlinkJobVersion::getImageUri, FlinkJobVersion::getImageDigest));
        prunedVersions.stream()
                .filter(Objects::nonNull)
                .forEach(version -> imageRegistryConfigService.deletePublishedImage(
                        tenantId, version.getImageUri(), version.getImageDigest()));
        flinkJobVersionMapper.delete(query);
    }

    private void reconcileJobAfterLatestVersionDeleted(FlinkJob job) {
        FlinkJobVersion latest = latestVersion(job.getId(), job.getTenantId());
        if (latest == null) {
            job.setPublishStatus(PublishStatus.UNPUBLISHED.value());
            if (FlinkK8sMode.isApplication(job)) {
                job.setApplicationImage(null);
            }
            flinkJobMapper.updateById(job);
            return;
        }

        FlinkJob snapshot = readSnapshot(latest, job);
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
        flinkJobMapper.updateById(job);
    }

    private Integer nextVersionNo(Long jobId, Long tenantId) {
        FlinkJobVersion latest = latestVersion(jobId, tenantId);
        return latest == null ? 1 : latest.getVersionNo() + 1;
    }

    private String writeSnapshot(FlinkJobResponse job) {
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
                .collect(Collectors.toMap(User::getId, FlinkJobVersionService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private FlinkJobVersion latestVersion(Long jobId, Long tenantId) {
        return flinkJobVersionMapper.selectOne(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getJobId, jobId)
                .eq(FlinkJobVersion::getTenantId, tenantId)
                .orderByDesc(FlinkJobVersion::getVersionNo)
                .last("LIMIT 1"));
    }

    static boolean samePublishDefinition(FlinkJob current, FlinkJob snapshot) {
        return Objects.equals(current.getJobName(), snapshot.getJobName())
                && Objects.equals(current.getJobType(), snapshot.getJobType())
                && Objects.equals(current.getRuntimeMode(), snapshot.getRuntimeMode())
                && Objects.equals(current.getSubmitType(), snapshot.getSubmitType())
                && Objects.equals(current.getExecutionMode(), snapshot.getExecutionMode())
                && Objects.equals(current.getClusterId(), snapshot.getClusterId())
                && Objects.equals(current.getServerConnectionId(), snapshot.getServerConnectionId())
                && Objects.equals(current.getAlertChannelId(), snapshot.getAlertChannelId())
                && Objects.equals(current.getAlertRule(), snapshot.getAlertRule())
                && Objects.equals(current.getContent(), snapshot.getContent())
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
