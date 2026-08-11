package com.rayflow.server.service;

import com.rayflow.server.model.response.resource.BatchOperationResponse;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class BatchOperationAccumulatorTest {

    @Test
    void countsResultsAndCapsFailureDetails() {
        BatchOperationAccumulator accumulator = new BatchOperationAccumulator();
        accumulator.recordSuccess();
        for (int index = 0; index < BatchOperationAccumulator.MAX_FAILURE_DETAILS + 1; index++) {
            accumulator.recordFailure((long) index, "job-" + index, "failed");
        }

        BatchOperationResponse response = accumulator.toResponse();

        assertThat(response.getProcessed()).isEqualTo(102);
        assertThat(response.getSucceeded()).isEqualTo(1);
        assertThat(response.getFailed()).isEqualTo(101);
        assertThat(response.isFailuresTruncated()).isTrue();
        assertThat(response.getFailures()).hasSize(BatchOperationAccumulator.MAX_FAILURE_DETAILS);
    }
}
