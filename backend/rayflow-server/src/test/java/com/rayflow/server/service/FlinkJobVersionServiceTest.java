package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkJobVersionServiceTest {

    @Test
    void rebuildsManagedK8sSqlRunnerArgsAfterCopyOrRename() {
        String oldName = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("source-job".getBytes(StandardCharsets.UTF_8));
        String newName = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("copied-job".getBytes(StandardCharsets.UTF_8));
        FlinkJob job = new FlinkJob();
        job.setJobName("copied-job");
        job.setParallelism(4);
        job.setRuntimeMode("STREAMING");
        job.setArgs("--sql-file /old/job.sql --job-name-base64 " + oldName
                + " --parallelism 1 --runtime-mode BATCH --custom-option custom-value");

        String args = FlinkJobVersionService.buildK8sSqlRunnerArgs(job);

        assertEquals("--sql-file " + FlinkJobImagePublisher.SQL_FILE_PATH
                + " --job-name-base64 " + newName
                + " --parallelism 4 --runtime-mode STREAMING --custom-option custom-value", args);
        assertFalse(args.contains(oldName));
    }

    @Test
    void preservesUnmanagedArgumentsContainingSqlFileText() {
        FlinkJob job = new FlinkJob();
        job.setJobName("sql-job");
        job.setArgs("--custom-option --sql-file-suffix");

        String args = FlinkJobVersionService.buildK8sSqlRunnerArgs(job);

        assertTrue(args.endsWith("--custom-option --sql-file-suffix"));
    }

    @Test
    void treatsSavepointPathAsRuntimeChoiceInsteadOfPublishedDefinition() {
        FlinkJob current = new FlinkJob();
        current.setSavepointPath("s3://bucket/savepoints/savepoint-new");
        FlinkJob snapshot = new FlinkJob();
        snapshot.setSavepointPath("s3://bucket/savepoints/savepoint-old");

        assertTrue(FlinkJobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void treatsDocumentationAndOrganizationFieldsAsMetadata() {
        FlinkJob current = new FlinkJob();
        current.setJobGroup("production");
        current.setDescription("new description");
        current.setJobTags("critical,streaming");
        current.setDocUrl("https://docs.example.com/jobs/orders");
        FlinkJob snapshot = new FlinkJob();
        snapshot.setJobGroup("development");
        snapshot.setDescription("old description");
        snapshot.setJobTags("streaming");
        snapshot.setDocUrl(null);

        assertTrue(FlinkJobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void treatsJobNameAsPublishedRuntimeDefinition() {
        FlinkJob current = new FlinkJob();
        current.setJobName("orders-v2");
        FlinkJob snapshot = new FlinkJob();
        snapshot.setJobName("orders");

        assertFalse(FlinkJobVersionService.samePublishDefinition(current, snapshot));
    }
}
