package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.enums.FlinkJobStatus;
import org.springframework.util.StringUtils;

final class FlinkJobDefinitionPolicy {

    private FlinkJobDefinitionPolicy() {
    }

    static boolean isStartBlockedStatus(String status) {
        return FlinkJobStatus.isStartBlocked(status);
    }

    static void normalize(FlinkJob job) {
        normalizeRuntimeMode(job);
        String jobType = StringUtils.hasText(job.getJobType()) ? job.getJobType().trim().toUpperCase() : "SQL";
        String executionMode = StringUtils.hasText(job.getExecutionMode())
                ? job.getExecutionMode().trim().toLowerCase()
                : "standalone";
        String submitType = StringUtils.hasText(job.getSubmitType())
                ? job.getSubmitType().trim().toUpperCase()
                : "REST";

        if (!"SQL".equals(jobType) && !"JAR".equals(jobType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的作业类型: " + jobType);
        }
        if (!"standalone".equals(executionMode) && !"k8s-application".equals(executionMode)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的部署模式: " + executionMode);
        }
        if ("k8s-application".equals(executionMode)) {
            if (!"K8S_APPLICATION".equals(submitType)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 只能使用 K8s Operator 提交通道");
            }
        } else if ("K8S_APPLICATION".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone Session 不能使用 K8s Operator 提交通道");
        } else if ("JAR".equals(jobType) && !"REST".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone JAR 作业只能使用 REST API 提交通道");
        } else if ("SQL".equals(jobType)
                && !"REST".equals(submitType)
                && !"SQL_GATEWAY".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone SQL 作业只能使用 REST API 或 SQL Gateway 提交通道");
        }

        job.setJobType(jobType);
        job.setExecutionMode(executionMode);
        job.setSubmitType(submitType);
    }

    static void validateRuntimeCompatibility(FlinkJob job, FlinkCluster cluster) {
        boolean jobUsesK8sApplication = "k8s-application".equalsIgnoreCase(job.getExecutionMode());
        boolean runtimeIsK8sApplication = FlinkK8sMode.isApplication(cluster);
        if (jobUsesK8sApplication != runtimeIsK8sApplication) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), jobUsesK8sApplication
                    ? "K8s Application 必须选择 Kubernetes Application 运行时"
                    : "Standalone Session 不能选择 Kubernetes Application 运行时");
        }
    }

    private static void normalizeRuntimeMode(FlinkJob job) {
        if (!StringUtils.hasText(job.getRuntimeMode())) {
            job.setRuntimeMode("STREAMING");
            return;
        }
        job.setRuntimeMode("BATCH".equalsIgnoreCase(job.getRuntimeMode()) ? "BATCH" : "STREAMING");
    }
}
