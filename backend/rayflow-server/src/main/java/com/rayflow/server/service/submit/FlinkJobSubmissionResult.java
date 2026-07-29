package com.rayflow.server.service.submit;

import com.rayflow.server.model.enums.FlinkJobStatus;
import org.springframework.util.StringUtils;

public record FlinkJobSubmissionResult(String trackingId, String status, String runtimeFlinkJobId) {

    public static FlinkJobSubmissionResult running(String flinkJobId) {
        if (!StringUtils.hasText(flinkJobId)) {
            throw new IllegalArgumentException("flinkJobId is required");
        }
        return new FlinkJobSubmissionResult(flinkJobId, FlinkJobStatus.RUNNING.value(), flinkJobId);
    }

    public static FlinkJobSubmissionResult finished(String operationId) {
        return finished(operationId, null);
    }

    public static FlinkJobSubmissionResult finished(String operationId, String runtimeFlinkJobId) {
        return new FlinkJobSubmissionResult(operationId, FlinkJobStatus.FINISHED.value(), runtimeFlinkJobId);
    }

    public boolean terminal() {
        return FlinkJobStatus.isTerminal(status);
    }
}
