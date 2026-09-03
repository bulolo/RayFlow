package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkJobDefinitionPolicyTest {

    @Test
    void blocksActiveExecutionsButAllowsSuspendedJobsToRestart() {
        assertTrue(FlinkJobDefinitionPolicy.isStartBlockedStatus("RUNNING"));
        assertTrue(FlinkJobDefinitionPolicy.isStartBlockedStatus("SUBMITTING"));
        assertFalse(FlinkJobDefinitionPolicy.isStartBlockedStatus("SUSPENDED"));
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

    @Test
    void normalizesCommonK8sMemoryUnitsBeforeValidation() {
        FlinkJob job = job("SQL", "k8s-application", "K8S_APPLICATION");
        job.setJobManagerMemory("2048mb");
        job.setTaskManagerMemory("2 g");

        FlinkJobDefinitionPolicy.normalize(job);

        assertEquals("2048Mi", job.getJobManagerMemory());
        assertEquals("2Gi", job.getTaskManagerMemory());
    }

    @Test
    void rejectsK8sResourceKeysInAdvancedFlinkConfig() {
        FlinkJob job = job("SQL", "k8s-application", "K8S_APPLICATION");
        job.setFlinkConfig("""
                {
                  "pipeline.name": "legacy-name",
                  "execution.checkpointing.interval": "30s",
                  "kubernetes.jobmanager.cpu.amount": "0.5",
                  "taskmanager.memory.process.size": "2048m"
                }
                """);

        BusinessException exception = assertThrows(BusinessException.class,
                () -> FlinkJobDefinitionPolicy.validateResourceConfigOwnership(job, new ObjectMapper()));
        assertTrue(exception.getMessage().contains("运行资源"));
        assertTrue(exception.getMessage().contains("pipeline.name"));
        assertTrue(exception.getMessage().contains("kubernetes.jobmanager.cpu.amount"));
        assertTrue(exception.getMessage().contains("taskmanager.memory.process.size"));
    }

    @Test
    void allowsBehaviorConfigForK8sAndNativeResourceConfigForStandalone() {
        FlinkJob k8sJob = job("SQL", "k8s-application", "K8S_APPLICATION");
        k8sJob.setFlinkConfig("""
                {
                  "execution.checkpointing.interval": "30s",
                  "kubernetes.taskmanager.cpu.limit-factor": "2"
                }
                """);
        FlinkJobDefinitionPolicy.validateResourceConfigOwnership(k8sJob, new ObjectMapper());

        FlinkJob standaloneJob = job("SQL", "standalone", "REST");
        standaloneJob.setFlinkConfig("{\"jobmanager.memory.process.size\":\"2048m\"}");
        FlinkJobDefinitionPolicy.validateResourceConfigOwnership(standaloneJob, new ObjectMapper());
    }

    @Test
    void rejectsJobNameParallelismAndClusterSlotsInStandaloneAdvancedConfig() {
        FlinkJob job = job("SQL", "standalone", "SQL_GATEWAY");
        job.setFlinkConfig("""
                {
                  "pipeline.name": "legacy-name",
                  "execution.runtime-mode": "batch",
                  "parallelism.default": 5,
                  "taskmanager.numberOfTaskSlots": 5
                }
                """);

        BusinessException exception = assertThrows(BusinessException.class,
                () -> FlinkJobDefinitionPolicy.validateResourceConfigOwnership(job, new ObjectMapper()));
        assertTrue(exception.getMessage().contains("作业名称、运行模式和并行度"));
        assertTrue(exception.getMessage().contains("pipeline.name"));
        assertTrue(exception.getMessage().contains("execution.runtime-mode"));
        assertTrue(exception.getMessage().contains("parallelism.default"));
        assertTrue(exception.getMessage().contains("taskmanager.numberOfTaskSlots"));
    }

    @Test
    void rejectsK8sJobStorageDirectoryOverrides() {
        FlinkJob job = job("SQL", "k8s-application", "K8S_APPLICATION");
        job.setFlinkConfig("{\"execution.checkpointing.dir\":\"file:///tmp/custom\"}");

        BusinessException exception = assertThrows(BusinessException.class,
                () -> FlinkJobDefinitionPolicy.validateResourceConfigOwnership(job, new ObjectMapper()));
        assertTrue(exception.getMessage().contains("改用运行时目录"));
    }

    @Test
    void rejectsSqlRuntimeModeThatDiffersFromSelection() {
        FlinkJob job = job("SQL", "standalone", "SQL_GATEWAY");
        job.setRuntimeMode("STREAMING");
        job.setContent("""
                -- SET 'execution.runtime-mode' = 'streaming';
                SET 'execution.runtime-mode' = 'batch';
                INSERT INTO sink_table SELECT * FROM source_table;
                """);

        BusinessException exception = assertThrows(BusinessException.class,
                () -> FlinkJobDefinitionPolicy.validateSqlRuntimeModeConsistency(job));
        assertTrue(exception.getMessage().contains("同步为“批处理”"));

        job.setRuntimeMode("BATCH");
        assertEquals("BATCH", FlinkJobDefinitionPolicy.validateSqlRuntimeModeConsistency(job));
    }

    @Test
    void appliesSelectedRuntimeModeWhenSqlDoesNotSetOne() {
        String sql = "INSERT INTO sink_table SELECT * FROM source_table";

        assertEquals("SET 'execution.runtime-mode' = 'BATCH';\n\n" + sql,
                FlinkJobDefinitionPolicy.applySqlRuntimeMode(sql, "BATCH"));
        assertEquals("SET 'execution.runtime-mode' = 'STREAMING';\n\n" + sql,
                FlinkJobDefinitionPolicy.applySqlRuntimeMode(sql, "STREAMING"));
    }

    @Test
    void keepsMatchingSqlRuntimeModeWithoutAddingDuplicateSet() {
        String sql = "SET 'execution.runtime-mode' = 'batch';\nINSERT INTO sink_table SELECT * FROM source_table";

        assertEquals(sql, FlinkJobDefinitionPolicy.applySqlRuntimeMode(sql, "BATCH"));
    }

    private static FlinkJob job(String jobType, String executionMode, String submitType) {
        FlinkJob job = new FlinkJob();
        job.setJobType(jobType);
        job.setExecutionMode(executionMode);
        job.setSubmitType(submitType);
        return job;
    }
}
