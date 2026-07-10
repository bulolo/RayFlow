package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkJobDefinitionPolicyTest {

    @Test
    void blocksStartingWhileAnExecutionStillOwnsRuntimeResources() {
        assertTrue(FlinkJobDefinitionPolicy.isStartBlockedStatus("RUNNING"));
        assertTrue(FlinkJobDefinitionPolicy.isStartBlockedStatus("SUBMITTING"));
        assertTrue(FlinkJobDefinitionPolicy.isStartBlockedStatus("SUSPENDED"));
        assertFalse(FlinkJobDefinitionPolicy.isStartBlockedStatus("FINISHED"));
        assertFalse(FlinkJobDefinitionPolicy.isStartBlockedStatus("FAILED"));
    }

    @Test
    void acceptsOnlySubmitChannelsAllowedByDeploymentModeAndJobType() {
        FlinkJob standaloneSql = job("SQL", "standalone", "SQL_GATEWAY");
        FlinkJobDefinitionPolicy.normalize(standaloneSql);
        assertEquals("SQL_GATEWAY", standaloneSql.getSubmitType());

        FlinkJob k8sJar = job("JAR", "k8s-application", "K8S_APPLICATION");
        FlinkJobDefinitionPolicy.normalize(k8sJar);
        assertEquals("K8S_APPLICATION", k8sJar.getSubmitType());

        assertThrows(BusinessException.class,
                () -> FlinkJobDefinitionPolicy.normalize(job("SQL", "standalone", "K8S_APPLICATION")));
        assertThrows(BusinessException.class,
                () -> FlinkJobDefinitionPolicy.normalize(job("SQL", "k8s-application", "REST")));
        assertThrows(BusinessException.class,
                () -> FlinkJobDefinitionPolicy.normalize(job("JAR", "standalone", "SQL_GATEWAY")));
    }

    private static FlinkJob job(String jobType, String executionMode, String submitType) {
        FlinkJob job = new FlinkJob();
        job.setJobType(jobType);
        job.setExecutionMode(executionMode);
        job.setSubmitType(submitType);
        return job;
    }
}
