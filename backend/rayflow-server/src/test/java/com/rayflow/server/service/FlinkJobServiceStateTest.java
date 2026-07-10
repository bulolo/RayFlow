package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkJobServiceStateTest {

    @Test
    void blocksStartingWhileAnExecutionStillOwnsRuntimeResources() {
        assertTrue(FlinkJobService.isStartBlockedStatus("RUNNING"));
        assertTrue(FlinkJobService.isStartBlockedStatus("SUBMITTING"));
        assertTrue(FlinkJobService.isStartBlockedStatus("SUSPENDED"));
        assertFalse(FlinkJobService.isStartBlockedStatus("FINISHED"));
        assertFalse(FlinkJobService.isStartBlockedStatus("FAILED"));
    }

    @Test
    void acceptsOnlySubmitChannelsAllowedByDeploymentModeAndJobType() {
        FlinkJob standaloneSql = job("SQL", "standalone", "SQL_GATEWAY");
        FlinkJobService.normalizeJobDefinition(standaloneSql);
        assertEquals("SQL_GATEWAY", standaloneSql.getSubmitType());

        FlinkJob k8sJar = job("JAR", "k8s-application", "K8S_APPLICATION");
        FlinkJobService.normalizeJobDefinition(k8sJar);
        assertEquals("K8S_APPLICATION", k8sJar.getSubmitType());

        assertThrows(BusinessException.class,
                () -> FlinkJobService.normalizeJobDefinition(job("SQL", "standalone", "K8S_APPLICATION")));
        assertThrows(BusinessException.class,
                () -> FlinkJobService.normalizeJobDefinition(job("SQL", "k8s-application", "REST")));
        assertThrows(BusinessException.class,
                () -> FlinkJobService.normalizeJobDefinition(job("JAR", "standalone", "SQL_GATEWAY")));
    }

    private static FlinkJob job(String jobType, String executionMode, String submitType) {
        FlinkJob job = new FlinkJob();
        job.setJobType(jobType);
        job.setExecutionMode(executionMode);
        job.setSubmitType(submitType);
        return job;
    }
}
