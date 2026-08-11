package com.rayflow.server.service;

import com.rayflow.server.model.response.resource.BatchOperationResponse;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;

final class BatchOperationAccumulator {

    static final int MAX_FAILURE_DETAILS = 100;

    private int succeeded;
    private int failed;
    private final List<BatchOperationResponse.Failure> failures = new ArrayList<>();

    void recordSuccess() {
        succeeded++;
    }

    void recordFailure(Long id, String name, String message) {
        failed++;
        if (failures.size() < MAX_FAILURE_DETAILS) {
            failures.add(BatchOperationResponse.Failure.builder()
                    .id(id)
                    .name(name)
                    .message(StringUtils.hasText(message) ? message : "操作失败")
                    .build());
        }
    }

    BatchOperationResponse toResponse() {
        return BatchOperationResponse.builder()
                .processed(succeeded + failed)
                .succeeded(succeeded)
                .failed(failed)
                .failuresTruncated(failed > failures.size())
                .failures(List.copyOf(failures))
                .build();
    }
}
