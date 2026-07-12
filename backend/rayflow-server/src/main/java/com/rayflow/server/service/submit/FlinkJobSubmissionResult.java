package com.rayflow.server.service.submit;

import com.rayflow.server.model.enums.FlinkJobStatus;
import org.springframework.util.StringUtils;

public record FlinkJobSubmissionResult(String trackingId, String status) {

    public static FlinkJobSubmissionResult running(String flinkJobId) {
        if (!StringUtils.hasText(flinkJobId)) {
            throw new IllegalArgumentException("flinkJobId is required");
        }
        return new FlinkJobSubmissionResult(flinkJobId, FlinkJobStatus.RUNNING.value());
    }

    public static FlinkJobSubmissionResult finished(String operationId) {
        return new FlinkJobSubmissionResult(operationId, FlinkJobStatus.FINISHED.value());
    }

    public boolean terminal() {
        return FlinkJobStatus.isTerminal(status);
    }
}
