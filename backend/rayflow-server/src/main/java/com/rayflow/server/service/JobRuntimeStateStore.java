package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.JobStatus;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Objects;

@Repository
@RequiredArgsConstructor
class JobRuntimeStateStore {

    private final JobMapper jobMapper;
    private final JobExecutionService executionService;

    Job requireForUpdate(Long id, Long tenantId) {
        Job job = findForUpdate(id, tenantId);
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Job failSubmission(JobExecution execution, String errorLog) {
        Job job = findForUpdate(execution.getJobId(), execution.getTenantId());
        if (job == null || !executionService.failIfSubmitting(execution, errorLog)) {
            return null;
        }
        if (isCurrentSubmission(job, execution)) {
            job.setStatus(JobStatus.FAILED.value());
            persistTrackingState(job, true);
            return job;
        }
        return null;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Job completeSubmission(JobExecution execution, String status, String flinkJobId, String deploymentName) {
        Job job = findForUpdate(execution.getJobId(), execution.getTenantId());
        if (job == null || !isCurrentSubmission(job, execution)
                || !executionService.completeIfSubmitting(execution, status, flinkJobId, deploymentName, null)) {
            return null;
        }
        boolean terminal = FlinkExecutionStatus.isTerminal(status);
        job.setStatus(status);
        job.setFlinkJobId(terminal ? null : flinkJobId);
        job.setK8sDeploymentName(terminal ? null : deploymentName);
        persistTrackingState(job, terminal);
        return job;
    }

    private static boolean isCurrentSubmission(Job job, JobExecution execution) {
        return Objects.equals(job.getCurrentExecutionId(), execution.getId()) && JobStatus.SUBMITTING.is(job.getStatus());
    }

    private Job findForUpdate(Long id, Long tenantId) {
        return jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantId)
                .last("LIMIT 1 FOR UPDATE"));
    }

    void persistTrackingState(Job job, boolean clearRuntimeReferences) {
        if (job == null || job.getId() == null) {
            return;
        }
        LambdaUpdateWrapper<Job> update = new LambdaUpdateWrapper<Job>()
                .eq(Job::getId, job.getId())
                .set(Job::getStatus, job.getStatus())
                .set(Job::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(Job::getFlinkJobId, clearRuntimeReferences ? null : job.getFlinkJobId())
                .set(Job::getK8sDeploymentName, clearRuntimeReferences ? null : job.getK8sDeploymentName());
        jobMapper.update(null, update);
    }
}
