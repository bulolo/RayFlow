package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.Job;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JobDefinitionPolicyTest {
    @Test
    void sessionCannotOverrideSharedResourcesButAllowsJobStateDirectories() {
        Job session = job("SQL", "k8s-session", "REST");
        session.setTaskManagerMemory("4Gi");
        JobDefinitionPolicy.normalize(session);
        org.junit.jupiter.api.Assertions.assertNull(session.getTaskManagerMemory());
        session.setFlinkConfig("{\"taskmanager.memory.process.size\":\"4g\"}");
        assertThrows(BusinessException.class, () -> JobDefinitionPolicy.validateResourceConfigOwnership(session, new ObjectMapper()));
        session.setFlinkConfig("{\"execution.checkpointing.dir\":\"s3://state/job\"}");
        assertDoesNotThrow(() -> JobDefinitionPolicy.validateResourceConfigOwnership(session, new ObjectMapper()));
        assertTrue(JobDefinitionPolicy.controlledFlinkConfigKeys("k8s-session").contains("taskmanager.memory.process.size"));
    }
    @Test
    void sessionSupportsSqlGatewayAndCannotCrossRuntimeModes() {
        Job session = job("SQL", "k8s-session", "REST");
        assertDoesNotThrow(() -> JobDefinitionPolicy.normalize(session));
        assertDoesNotThrow(() -> JobDefinitionPolicy.normalize(job("SQL", "k8s-session", "SQL_GATEWAY")));
        assertThrows(BusinessException.class, () -> JobDefinitionPolicy.normalize(job("JAR", "k8s-session", "SQL_GATEWAY")));
        com.rayflow.server.model.entity.FlinkCluster cluster = new com.rayflow.server.model.entity.FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        assertDoesNotThrow(() -> JobDefinitionPolicy.validateRuntimeCompatibility(session, cluster));
        assertThrows(BusinessException.class, () -> JobDefinitionPolicy.validateRuntimeCompatibility(job("SQL", "standalone", "REST"), cluster));
        cluster.setDeploymentMode("application");
        assertThrows(BusinessException.class, () -> JobDefinitionPolicy.validateRuntimeCompatibility(session, cluster));
    }

    @Test
    void blocksActiveExecutionsButAllowsSuspendedJobsToRestart() {
        assertTrue(JobDefinitionPolicy.isStartBlockedStatus("RUNNING"));
        assertTrue(JobDefinitionPolicy.isStartBlockedStatus("SUBMITTING"));
        assertFalse(JobDefinitionPolicy.isStartBlockedStatus("SUSPENDED"));
        assertFalse(JobDefinitionPolicy.isStartBlockedStatus("FINISHED"));
        assertFalse(JobDefinitionPolicy.isStartBlockedStatus("FAILED"));
    }

    @Test
    void acceptsOnlySubmitChannelsAllowedByDeploymentModeAndJobType() {
        Job standaloneSql = job("SQL", "standalone", "SQL_GATEWAY");
        JobDefinitionPolicy.normalize(standaloneSql);
        assertEquals("SQL_GATEWAY", standaloneSql.getSubmitType());

        Job k8sJar = job("JAR", "k8s-application", "K8S_APPLICATION");
        JobDefinitionPolicy.normalize(k8sJar);
        assertEquals("K8S_APPLICATION", k8sJar.getSubmitType());

        assertThrows(BusinessException.class,
                () -> JobDefinitionPolicy.normalize(job("SQL", "standalone", "K8S_APPLICATION")));
        assertThrows(BusinessException.class,
                () -> JobDefinitionPolicy.normalize(job("SQL", "k8s-application", "REST")));
        assertThrows(BusinessException.class,
                () -> JobDefinitionPolicy.normalize(job("JAR", "standalone", "SQL_GATEWAY")));
    }

    @Test
    void normalizesCommonK8sMemoryUnitsBeforeValidation() {
        Job job = job("SQL", "k8s-application", "K8S_APPLICATION");
        job.setJobManagerMemory("2048mb");
        job.setTaskManagerMemory("2 g");

        JobDefinitionPolicy.normalize(job);

        assertEquals("2048Mi", job.getJobManagerMemory());
        assertEquals("2Gi", job.getTaskManagerMemory());
    }

    @Test
    void rejectsK8sResourceKeysInAdvancedFlinkConfig() {
        Job job = job("SQL", "k8s-application", "K8S_APPLICATION");
        job.setFlinkConfig("""
                {
                  "pipeline.name": "legacy-name",
                  "execution.checkpointing.interval": "30s",
                  "kubernetes.jobmanager.cpu.amount": "0.5",
                  "taskmanager.memory.process.size": "2048m"
                }
                """);

        BusinessException exception = assertThrows(BusinessException.class,
                () -> JobDefinitionPolicy.validateResourceConfigOwnership(job, new ObjectMapper()));
        assertTrue(exception.getMessage().contains("运行资源"));
        assertTrue(exception.getMessage().contains("pipeline.name"));
        assertTrue(exception.getMessage().contains("kubernetes.jobmanager.cpu.amount"));
        assertTrue(exception.getMessage().contains("taskmanager.memory.process.size"));
    }

    @Test
    void allowsBehaviorConfigForK8sAndNativeResourceConfigForStandalone() {
        Job k8sJob = job("SQL", "k8s-application", "K8S_APPLICATION");
        k8sJob.setFlinkConfig("""
                {
                  "execution.checkpointing.interval": "30s",
                  "kubernetes.taskmanager.cpu.limit-factor": "2"
                }
                """);
        JobDefinitionPolicy.validateResourceConfigOwnership(k8sJob, new ObjectMapper());

        Job standaloneJob = job("SQL", "standalone", "REST");
        standaloneJob.setFlinkConfig("{\"jobmanager.memory.process.size\":\"2048m\"}");
        JobDefinitionPolicy.validateResourceConfigOwnership(standaloneJob, new ObjectMapper());
    }

    @Test
    void rejectsJobNameParallelismAndClusterSlotsInStandaloneAdvancedConfig() {
        Job job = job("SQL", "standalone", "SQL_GATEWAY");
        job.setFlinkConfig("""
                {
                  "pipeline.name": "legacy-name",
                  "execution.runtime-mode": "batch",
                  "parallelism.default": 5,
                  "taskmanager.numberOfTaskSlots": 5
                }
                """);

        BusinessException exception = assertThrows(BusinessException.class,
                () -> JobDefinitionPolicy.validateResourceConfigOwnership(job, new ObjectMapper()));
        assertTrue(exception.getMessage().contains("作业名称、运行模式和并行度"));
        assertTrue(exception.getMessage().contains("pipeline.name"));
        assertTrue(exception.getMessage().contains("execution.runtime-mode"));
        assertTrue(exception.getMessage().contains("parallelism.default"));
        assertTrue(exception.getMessage().contains("taskmanager.numberOfTaskSlots"));
    }

    @Test
    void rejectsK8sJobStorageDirectoryOverrides() {
        Job job = job("SQL", "k8s-application", "K8S_APPLICATION");
        job.setFlinkConfig("{\"execution.checkpointing.dir\":\"file:///tmp/custom\"}");

        BusinessException exception = assertThrows(BusinessException.class,
                () -> JobDefinitionPolicy.validateResourceConfigOwnership(job, new ObjectMapper()));
        assertTrue(exception.getMessage().contains("改用运行时目录"));
    }

    @Test
    void rejectsSqlRuntimeModeThatDiffersFromSelection() {
        Job job = job("SQL", "standalone", "SQL_GATEWAY");
        job.setRuntimeMode("STREAMING");
        job.setContent("""
                -- SET 'execution.runtime-mode' = 'streaming';
                SET 'execution.runtime-mode' = 'batch';
                INSERT INTO sink_table SELECT * FROM source_table;
                """);

        BusinessException exception = assertThrows(BusinessException.class,
                () -> JobDefinitionPolicy.validateSqlRuntimeModeConsistency(job));
        assertTrue(exception.getMessage().contains("同步为“批处理”"));

        job.setRuntimeMode("BATCH");
        assertEquals("BATCH", JobDefinitionPolicy.validateSqlRuntimeModeConsistency(job));
    }

    @Test
    void appliesSelectedRuntimeModeWhenSqlDoesNotSetOne() {
        String sql = "INSERT INTO sink_table SELECT * FROM source_table";

        assertEquals("SET 'execution.runtime-mode' = 'BATCH';\n\n" + sql,
                JobDefinitionPolicy.applySqlRuntimeMode(sql, "BATCH"));
        assertEquals("SET 'execution.runtime-mode' = 'STREAMING';\n\n" + sql,
                JobDefinitionPolicy.applySqlRuntimeMode(sql, "STREAMING"));
    }

    @Test
    void keepsMatchingSqlRuntimeModeWithoutAddingDuplicateSet() {
        String sql = "SET 'execution.runtime-mode' = 'batch';\nINSERT INTO sink_table SELECT * FROM source_table";

        assertEquals(sql, JobDefinitionPolicy.applySqlRuntimeMode(sql, "BATCH"));
    }

    private static Job job(String jobType, String executionMode, String submitType) {
        Job job = new Job();
        job.setJobType(jobType);
        job.setExecutionMode(executionMode);
        job.setSubmitType(submitType);
        return job;
    }
}
