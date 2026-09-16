package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.Job;

public record FlinkRuntimeReferenceResponse(Long id, String jobName, String jobType, String status) {
    public static FlinkRuntimeReferenceResponse from(Job job) {
        return new FlinkRuntimeReferenceResponse(job.getId(), job.getJobName(), job.getJobType(), job.getStatus());
    }
}
