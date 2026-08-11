package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class BatchOperationResponse {

    private int processed;
    private int succeeded;
    private int failed;
    private boolean failuresTruncated;
    private List<Failure> failures;

    @Data
    @Builder
    public static class Failure {
        private Long id;
        private String name;
        private String message;
    }
}
