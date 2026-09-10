package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.enums.JobStatus;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Finds active jobs and delegates reconciliation to the single runtime status service.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class FlinkJobStatusWatcher {

    private static final int SCAN_BATCH_SIZE = 100;
    private static final int SYNC_CONCURRENCY = 4;

    private final JobMapper jobMapper;
    private final JobStatusSyncService jobStatusSyncService;
    private final FlinkSavepointService flinkSavepointService;
    private final RayflowFlinkProperties flinkProperties;

    private ScheduledExecutorService scheduler;
    private ExecutorService syncExecutor;

    @PostConstruct
    public void start() {
        scheduler = Executors.newSingleThreadScheduledExecutor(runnable -> daemonThread(
                runnable, "flink-job-status-watcher"));
        syncExecutor = Executors.newFixedThreadPool(SYNC_CONCURRENCY, runnable -> daemonThread(
                runnable, "flink-job-status-sync"));
        int watchIntervalSeconds = flinkProperties.watcher().intervalSeconds();
        scheduler.scheduleWithFixedDelay(this::doWatch, 10, watchIntervalSeconds, TimeUnit.SECONDS);
        log.info("Flink job status watcher started: interval={}s, batchSize={}, concurrency={}",
                watchIntervalSeconds, SCAN_BATCH_SIZE, SYNC_CONCURRENCY);
    }

    @PreDestroy
    public void stop() {
        shutdownNow(scheduler);
        shutdownNow(syncExecutor);
        log.info("Flink job status watcher stopped");
    }

    void doWatch() {
        try {
            long lastJobId = 0L;
            int submitted = 0;
            while (true) {
                List<Job> batch = listActiveJobsAfter(lastJobId);
                if (batch.isEmpty()) {
                    break;
                }
                List<Callable<Void>> tasks = batch.stream()
                        .<Callable<Void>>map(job -> () -> {
                            syncJob(job);
                            return null;
                        })
                        .toList();
                syncExecutor.invokeAll(tasks);
                submitted += batch.size();
                lastJobId = batch.get(batch.size() - 1).getId();
                if (batch.size() < SCAN_BATCH_SIZE) {
                    break;
                }
            }
            if (submitted > 0) {
                log.debug("Submitted {} active Flink jobs for status reconciliation", submitted);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.info("Flink job status watch cycle interrupted");
        } catch (Exception e) {
            log.error("Flink job status watch cycle failed: {}", e.getMessage(), e);
        }
    }

    private List<Job> listActiveJobsAfter(long lastJobId) {
        return jobMapper.selectList(new LambdaQueryWrapper<Job>()
                .select(Job::getId, Job::getTenantId, Job::getClusterId,
                        Job::getStatus, Job::getCurrentExecutionId,
                        Job::getFlinkJobId, Job::getK8sDeploymentName)
                .in(Job::getStatus, JobStatus.RUNNING.value(), JobStatus.SUBMITTING.value())
                .isNotNull(Job::getClusterId)
                .gt(Job::getId, lastJobId)
                .orderByAsc(Job::getId)
                .last("LIMIT " + SCAN_BATCH_SIZE));
    }

    private void syncJob(Job job) {
        try {
            // Capture before reconciliation can clear the runtime reference on a
            // terminal transition. The watcher already runs periodically for
            // active Flink jobs, so this provides the durable history heartbeat.
            flinkSavepointService.captureCheckpoints(job);
            jobStatusSyncService.syncJobStatusForTenant(job, job.getTenantId());
        } catch (Exception e) {
            log.warn("Failed to reconcile Flink job status: jobId={}, tenantId={}, error={}",
                    job.getId(), job.getTenantId(), e.getMessage());
        }
    }

    private static Thread daemonThread(Runnable runnable, String name) {
        Thread thread = new Thread(runnable, name);
        thread.setDaemon(true);
        return thread;
    }

    private static void shutdownNow(ExecutorService executor) {
        if (executor != null && !executor.isShutdown()) {
            executor.shutdownNow();
        }
    }
}
