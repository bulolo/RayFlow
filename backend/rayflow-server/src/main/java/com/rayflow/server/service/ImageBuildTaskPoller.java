package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.config.properties.RayflowImagePublishProperties;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.enums.PublishStatus;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.List;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;

/**
 * 后台定时轮询，将 Worker 容器中「正在构建」的镜像任务状态同步回 RayFlow 数据库。
 *
 * <p>轮询逻辑：
 * <ol>
 *   <li>查询所有 {@code image_publish_status = 'BUILDING'} 且持有 {@code image_build_task_id} 的版本记录；</li>
 *   <li>向 worker 查询每个 taskId 的状态；</li>
 *   <li>若任务已完成（SUCCEEDED / FAILED），更新版本记录和对应作业的 {@code applicationImage} 字段。</li>
 * </ol>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ImageBuildTaskPoller {

    private static final int MAX_IMAGE_BUILD_LOG_LENGTH = 512 * 1024;

    private final FlinkJobVersionMapper flinkJobVersionMapper;
    private final ImageBuildWorkerClient workerClient;
    private final FlinkJobVersionService flinkJobVersionService;
    private final RayflowImagePublishProperties imagePublishProperties;

    /**
     * 每 10 秒轮询一次。fixedDelay 保证上一次执行完毕后再等待 10s，避免并发堆积。
     */
    @Scheduled(fixedDelay = 10_000)
    public void poll() {
        List<FlinkJobVersion> buildingVersions = flinkJobVersionMapper.selectList(
                new LambdaQueryWrapper<FlinkJobVersion>()
                        .select(FlinkJobVersion::getId, FlinkJobVersion::getJobId,
                                FlinkJobVersion::getTenantId, FlinkJobVersion::getImageBuildTaskId,
                                FlinkJobVersion::getCreatedAt, FlinkJobVersion::getUpdatedAt)
                        .eq(FlinkJobVersion::getImagePublishStatus, PublishStatus.BUILDING.value())
                        .isNotNull(FlinkJobVersion::getImageBuildTaskId)
                        .orderByAsc(FlinkJobVersion::getUpdatedAt, FlinkJobVersion::getId)
                        .last("LIMIT 100")
        );

        if (buildingVersions.isEmpty()) {
            return;
        }

        log.debug("[build-poller] checking {} building version(s)", buildingVersions.size());

        for (FlinkJobVersion version : buildingVersions) {
            try {
                pollOne(version);
            } catch (Exception e) {
                log.warn("[build-poller] failed to poll taskId={}: {}", version.getImageBuildTaskId(), e.getMessage());
            }
        }
    }

    private void pollOne(FlinkJobVersion version) {
        String taskId = version.getImageBuildTaskId();
        ImageBuildWorkerClient.WorkerTaskResponse status = workerClient.getTaskStatus(taskId);

        if (status == null) {
            if (isTimedOut(version)) {
                markFailed(version, "镜像构建任务在 Worker 中不存在或已超过等待时间，请重试构建");
            } else {
                log.debug("[build-poller] task not found on worker: taskId={} versionId={}", taskId, version.getId());
            }
            return;
        }

        String workerStatus = status.getStatus();

        if (!"SUCCEEDED".equals(workerStatus) && !"FAILED".equals(workerStatus)) {
            syncRunningLog(version, status);
            if (isTimedOut(version, status)) {
                markFailed(version, "镜像构建超过 " + imagePublishProperties.timeoutSeconds() + " 秒，请检查 Worker 日志后重试");
            }
            return;
        }

        // Map worker status → publish status
        String publishStatus = "SUCCEEDED".equals(workerStatus) ? PublishStatus.PUBLISHED.value() : PublishStatus.FAILED.value();

        version.setImagePublishStatus(publishStatus);
        version.setImageUri(status.getImageUri());
        version.setImageDigest(status.getImageDigest());
        version.setImagePublishLog(truncateLog(status.getLog()));
        flinkJobVersionMapper.updateById(version);

        if ("SUCCEEDED".equals(workerStatus) && StringUtils.hasText(status.getImageUri())) {
            flinkJobVersionService.markVersionImagePublished(version, status.getImageUri(), status.getImageDigest(), truncateLog(status.getLog()));
        }
        flinkJobVersionService.pruneByRetention(version.getJobId(), version.getTenantId());

        log.info("[build-poller] taskId={} finished with status={} versionId={} imageUri={}",
                taskId, publishStatus, version.getId(), status.getImageUri());
    }

    private String truncateLog(String log) {
        if (log == null) return null;
        return log.length() > MAX_IMAGE_BUILD_LOG_LENGTH
                ? log.substring(log.length() - MAX_IMAGE_BUILD_LOG_LENGTH)
                : log;
    }

    private void syncRunningLog(FlinkJobVersion version, ImageBuildWorkerClient.WorkerTaskResponse status) {
        String log = truncateLog(status.getLog());
        if (!StringUtils.hasText(log)) {
            return;
        }
        version.setImagePublishLog(log);
        flinkJobVersionMapper.updateById(version);
    }

    private boolean isTimedOut(FlinkJobVersion version) {
        return isTimedOut(version, imagePublishProperties.timeoutSeconds(), LocalDateTime.now());
    }

    private boolean isTimedOut(FlinkJobVersion version, ImageBuildWorkerClient.WorkerTaskResponse status) {
        if (status != null && StringUtils.hasText(status.getStartedAt())) {
            try {
                Instant startedAt = Instant.parse(status.getStartedAt());
                return isTimedOut(startedAt, imagePublishProperties.timeoutSeconds(), Instant.now());
            } catch (RuntimeException ignored) {
                log.debug("[build-poller] invalid worker startedAt: taskId={} startedAt={}",
                        status.getTaskId(), status.getStartedAt());
            }
        }
        return isTimedOut(version);
    }

    static boolean isTimedOut(FlinkJobVersion version, long timeoutSeconds, LocalDateTime now) {
        LocalDateTime buildStartedAt = version.getUpdatedAt() != null
                ? version.getUpdatedAt()
                : version.getCreatedAt();
        return buildStartedAt != null
                && Duration.between(buildStartedAt, now).getSeconds() >= Math.max(60, timeoutSeconds);
    }

    static boolean isTimedOut(Instant startedAt, long timeoutSeconds, Instant now) {
        return startedAt != null
                && Duration.between(startedAt, now).getSeconds() >= Math.max(60, timeoutSeconds);
    }

    private void markFailed(FlinkJobVersion version, String message) {
        version.setImagePublishStatus(PublishStatus.FAILED.value());
        version.setImagePublishLog(message);
        flinkJobVersionMapper.updateById(version);
        log.warn("[build-poller] marked missing or timed-out task as failed: taskId={} versionId={}",
                version.getImageBuildTaskId(), version.getId());
    }
}
