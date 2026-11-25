package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.Job;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PaimonStartupPolicyTest {

    private final PaimonStartupPolicy policy = new PaimonStartupPolicy(new ObjectMapper());

    @Test
    void appliesJobLevelTimestampToTheSubmissionPathThatConsumesIt() {
        var options = new PaimonStartupPolicy.Options("from-timestamp", 42L, null, null);
        Job gatewayJob = sqlJob("SQL_GATEWAY");
        Job runnerJob = sqlJob("REST");
        runnerJob.setArgs("--runtime-mode STREAMING");

        policy.applySqlSettings(gatewayJob, options, policy.validate(gatewayJob, null, options));
        policy.applyRunnerArguments(gatewayJob, options);
        policy.applySqlSettings(runnerJob, options, policy.validate(runnerJob, null, options));
        policy.applyRunnerArguments(runnerJob, options);

        assertThat(gatewayJob.getContent()).startsWith(
                "SET 'scan.mode' = 'from-timestamp';\nSET 'scan.timestamp-millis' = '42';");
        assertThat(gatewayJob.getArgs()).isNull();
        assertThat(runnerJob.getContent()).isEqualTo("INSERT INTO sink SELECT * FROM paimon.analytics.orders");
        assertThat(runnerJob.getArgs()).isEqualTo(
                "--runtime-mode STREAMING --paimon-startup-mode from-timestamp --paimon-startup-timestamp-millis 42");
    }

    @Test
    void validatesTableOverridesBeforeGeneratingSqlAndRejectsCombiningWithASavepoint() {
        Job job = sqlJob("SQL_GATEWAY");
        var options = new PaimonStartupPolicy.Options(null, null, null, """
                [{"table":"paimon.analytics.orders","mode":"from-snapshot","snapshotId":7}]
                """);

        var tableOverrides = policy.validate(job, null, options);
        policy.applySqlSettings(job, options, tableOverrides);

        assertThat(job.getContent()).startsWith("SET 'paimon.paimon.analytics.orders.scan.mode' = 'from-snapshot';\n"
                + "SET 'paimon.paimon.analytics.orders.scan.snapshot-id' = '7';");
        assertThatThrownBy(() -> policy.validate(sqlJob("SQL_GATEWAY"), "s3://state/savepoint", options))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("Savepoint");
    }

    private static Job sqlJob(String submitType) {
        Job job = new Job();
        job.setJobType("SQL");
        job.setSubmitType(submitType);
        job.setContent("INSERT INTO sink SELECT * FROM paimon.analytics.orders");
        return job;
    }
}
