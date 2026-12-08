package com.rayflow.server.converter;

import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.model.request.job.JobRequest;

public final class JobConverter {

    private JobConverter() {
    }

    public static Job toEntity(JobRequest request) {
        Job job = new Job();
        job.setJobName(request.getJobName());
        job.setJobGroup(request.getJobGroup());
        job.setJobType(request.getJobType());
        job.setRuntimeMode(request.getRuntimeMode());
        job.setSubmitType(request.getSubmitType());
        job.setExecutionMode(request.getExecutionMode());
        job.setClusterId(request.getClusterId());
        job.setServerConnectionId(request.getServerConnectionId());
        job.setStarrocksConnectionId(request.getStarrocksConnectionId());
        job.setDataSourceConnectionId(request.getDataSourceConnectionId());
        job.setDatabaseSqlStatementType(request.getDatabaseSqlStatementType());
        job.setDatabaseSqlResultAssertions(request.getDatabaseSqlResultAssertions());
        job.setDatabaseSqlAssertionLogic(request.getDatabaseSqlAssertionLogic());
        job.setContent(request.getContent());
        job.setGenerateLineage(request.getGenerateLineage());
        job.setShellWorkingDirectory(request.getShellWorkingDirectory());
        job.setMainClass(request.getMainClass());
        job.setUdfFunctionName(request.getUdfFunctionName());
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
        job.setAlertRule(request.getAlertRule() != null ? request.getAlertRule() : JobStatus.FAILED.value());
        job.setAlertRecipients(request.getAlertRecipients());
        return job;
    }
}
