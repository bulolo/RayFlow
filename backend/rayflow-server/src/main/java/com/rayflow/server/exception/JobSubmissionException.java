package com.rayflow.server.exception;

import com.rayflow.common.exception.BusinessException;

public class JobSubmissionException extends BusinessException {
    public static final String EXECUTION_ID_HEADER = "X-RayFlow-Execution-Id";

    private final Long executionId;

    public JobSubmissionException(BusinessException failure, Long executionId) {
        super(failure.getCode(), failure.getHttpStatus(), failure.getMessage(), failure);
        this.executionId = executionId;
    }

    public Long getExecutionId() {
        return executionId;
    }
}
