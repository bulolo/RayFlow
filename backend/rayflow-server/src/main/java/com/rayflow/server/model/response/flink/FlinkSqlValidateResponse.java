package com.rayflow.server.model.response.flink;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class FlinkSqlValidateResponse {

    private Boolean valid;

    private String message;

    private Integer line;

    private Integer column;

    private Integer statementCount;

    private List<StatementResult> results;

    private Long validationRuntimeId;

    private String validationRuntimeName;

    private ValidationMode validationMode;

    public enum ValidationMode {
        REQUESTED_RUNTIME,
        BUILTIN_FALLBACK
    }

    @Data
    @Builder
    public static class StatementResult {

        private Integer index;

        private String type;

        private String sql;

        private String explain;

        private String error;

        private Boolean parseTrue;

        private Boolean explainTrue;

        private Long explainTimeMs;
    }
}
