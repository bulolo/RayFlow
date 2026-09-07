package com.rayflow.server.converter;

import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.model.request.flink.FlinkJobRequest;

public final class FlinkJobConverter {

    private FlinkJobConverter() {
    }

    public static FlinkJob toEntity(FlinkJobRequest request) {
        FlinkJob job = new FlinkJob();
        job.setJobName(request.getJobName());
        job.setJobGroup(request.getJobGroup());
        job.setJobType(request.getJobType());
        job.setRuntimeMode(request.getRuntimeMode());
        job.setSubmitType(request.getSubmitType());
        job.setExecutionMode(request.getExecutionMode());
        job.setClusterId(request.getClusterId());
        job.setServerConnectionId(request.getServerConnectionId());
        job.setContent(request.getContent());
        job.setShellWorkingDirectory(request.getShellWorkingDirectory());
        job.setMainClass(request.getMainClass());
        job.setArgs(request.getArgs());
        job.setFlinkConfig(request.getFlinkConfig());
        job.setParallelism(request.getParallelism());
        job.setJobManagerMemory(request.getJobManagerMemory());
        job.setJobManagerCpu(request.getJobManagerCpu());
        job.setTaskManagerMemory(request.getTaskManagerMemory());
        job.setTaskManagerCpu(request.getTaskManagerCpu());
        job.setTaskSlots(request.getTaskSlots());
        job.setDescription(request.getDescription());
        job.setJobTags(request.getJobTags());
        job.setDocUrl(request.getDocUrl());
        job.setSavepointPath(request.getSavepointPath());
        job.setJarUri(request.getJarUri());
        job.setDependencyRefs(request.getDependencyRefs());
        job.setAlertChannelId(request.getAlertChannelId());
        job.setAlertRule(request.getAlertRule() != null ? request.getAlertRule() : FlinkJobStatus.FAILED.value());
        return job;
    }
}
