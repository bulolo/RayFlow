package com.rayflow.server.model.response.flink;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * Environment-comparison snapshot. This intentionally does not reuse the regular
 * job export document, because comparison snapshots must never be accepted by the
 * production job-import workflow.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class FlinkSqlDraftComparisonDocument {
    private Integer schemaVersion;
    private String kind;
    private List<SqlDraft> jobs;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SqlDraft {
        private String jobName;
        private String jobGroup;
        private String content;
    }
}
