package com.rayflow.server.service.submit;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertEquals;

class SqlGatewayFlinkJobSubmitterTest {
    @Test
    void appliesSelectedRestoreAfterSqlSettingsAndBeforeInsertThenClosesSession() {
        var dependency = org.mockito.Mockito.mock(com.rayflow.server.service.JobDependencyValidator.class);
        org.mockito.Mockito.when(dependency.validateStandaloneJobResources(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                .thenReturn(List.of());
        var properties = new com.rayflow.server.config.properties.RayflowFlinkProperties(1, null, 1000, 1000, 1000, null,
                new com.rayflow.server.config.properties.RayflowFlinkProperties.SqlGateway(1000, 1000, 1000), null, null, null);
        var job = new Job();
        job.setId(1L);
        job.setJobType("SQL");
        job.setJobName("restore-test");
        job.setContent("SET 'execution.state-recovery.path' = 'file:///old'; INSERT INTO sink SELECT * FROM source");
        job.setSavepointPath("file:///selected");
        var cluster = new FlinkCluster();
        cluster.setGatewayAddress("http://unused:8083");
        var client = org.mockito.Mockito.mock(com.rayflow.flink.client.FlinkSqlGatewayClient.class);
            org.mockito.Mockito.when(client.openSession(org.mockito.ArgumentMatchers.anyString())).thenReturn("session");
            org.mockito.Mockito.when(client.executeStatement(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString())).thenReturn("op");
            org.mockito.Mockito.when(client.getOperationStatusDetail("session", "op")).thenReturn(
                    new com.rayflow.flink.client.FlinkSqlGatewayClient.OperationStatusDetail("FINISHED", java.util.Map.of()));
            org.mockito.Mockito.when(client.getExecutionJobId("session", "op")).thenReturn("job-id");
            var submitter = org.mockito.Mockito.spy(new SqlGatewayFlinkJobSubmitter(dependency, properties, new ObjectMapper()));
            org.mockito.Mockito.doReturn(client).when(submitter).gatewayClient(cluster);
            submitter.submit(job, cluster);
            var order = org.mockito.Mockito.inOrder(client);
            order.verify(client).executeStatement("session", "SET 'execution.state-recovery.path' = 'file:///old'");
            order.verify(client).executeStatement("session", "SET 'execution.state-recovery.path' = 'file:///selected'");
            order.verify(client).executeStatement("session", "INSERT INTO sink SELECT * FROM source");
            order.verify(client).closeSession("session");
    }

    @Test
    void recoversRunningDmlJobWhenGatewayOperationWaitTimesOut() {
        var dependency = org.mockito.Mockito.mock(com.rayflow.server.service.JobDependencyValidator.class);
        org.mockito.Mockito.when(dependency.validateStandaloneJobResources(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any())).thenReturn(List.of());
        var properties = new com.rayflow.server.config.properties.RayflowFlinkProperties(1, null, 1000, 10000, 10000, null,
                new com.rayflow.server.config.properties.RayflowFlinkProperties.SqlGateway(1000, 1000, 20), null, null, null);
        var job = new Job(); job.setId(30L); job.setJobType("SQL"); job.setJobName("dwm-crm-order-day-summary");
        job.setContent("INSERT INTO sink SELECT * FROM source");
        var cluster = new FlinkCluster(); cluster.setGatewayAddress("http://gateway:8083"); cluster.setAddress("http://rest:8081");
        cluster.setClusterType("kubernetes"); cluster.setDeploymentMode("session");
        var gateway = org.mockito.Mockito.mock(com.rayflow.flink.client.FlinkSqlGatewayClient.class);
        org.mockito.Mockito.when(gateway.openSession(org.mockito.ArgumentMatchers.anyString())).thenReturn("session");
        org.mockito.Mockito.when(gateway.executeStatement(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString())).thenReturn("op");
        org.mockito.Mockito.when(gateway.getOperationStatusDetail("session", "op")).thenReturn(
                new com.rayflow.flink.client.FlinkSqlGatewayClient.OperationStatusDetail("FINISHED", java.util.Map.of()),
                new com.rayflow.flink.client.FlinkSqlGatewayClient.OperationStatusDetail("FINISHED", java.util.Map.of()),
                new com.rayflow.flink.client.FlinkSqlGatewayClient.OperationStatusDetail("RUNNING", java.util.Map.of()));
        var rest = org.mockito.Mockito.mock(com.rayflow.flink.client.FlinkRestClient.class);
        org.mockito.Mockito.when(rest.findLatestJobIdByName(org.mockito.ArgumentMatchers.eq(job.getJobName()), org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.anyLong()))
                .thenReturn("flink-job-id");
        var submitter = org.mockito.Mockito.spy(new SqlGatewayFlinkJobSubmitter(dependency, properties, new ObjectMapper()));
        org.mockito.Mockito.doReturn(gateway).when(submitter).gatewayClient(cluster);
        org.mockito.Mockito.doReturn(rest).when(submitter).restClient(cluster);

        assertEquals("flink-job-id", submitter.submit(job, cluster).runtimeFlinkJobId());
        org.mockito.Mockito.verify(gateway).closeSession("session");
    }

    @Test
    void restoresSelectedSnapshotWithEscapedPathAndIgnoresBlankSelection() {
        assertEquals("SET 'execution.state-recovery.path' = 'file:///points/user''s/savepoint'",
                SqlGatewayFlinkJobSubmitter.savepointSetStatement(" file:///points/user's/savepoint "));
        assertEquals(null, SqlGatewayFlinkJobSubmitter.savepointSetStatement(null));
        assertEquals(null, SqlGatewayFlinkJobSubmitter.savepointSetStatement("  "));
    }

    @Test
    void rejectsMaintenanceRestoreBeforeOpeningGatewaySession() {
        var cluster = new FlinkCluster();
        cluster.setGatewayAddress("http://sql-gateway:8083");
        var job = new Job();
        job.setJobType("SQL");
        job.setContent("SHOW TABLES");
        job.setSavepointPath("file:///snapshot");
        assertThatThrownBy(() -> new SqlGatewayFlinkJobSubmitter(null, null, null).submit(job, cluster))
                .isInstanceOf(BusinessException.class).hasMessageContaining("仅支持 INSERT 作业");
    }

    @Test
    void buildsSessionParallelismFromStructuredJobValue() {
        assertEquals("SET 'parallelism.default' = '4'", SqlGatewayFlinkJobSubmitter.parallelismSetStatement(4));
        assertEquals("SET 'parallelism.default' = '1'", SqlGatewayFlinkJobSubmitter.parallelismSetStatement(null));
    }

    @Test
    void buildsSessionSetStatementsFromAdvancedFlinkConfig() {
        assertEquals(
                List.of(
                        "SET 'execution.checkpointing.interval' = '30s'",
                        "SET 'table.exec.source.idle-timeout' = '5s'",
                        "SET 'quoted''key' = 'quoted''value'"),
                SqlGatewayFlinkJobSubmitter.flinkConfigSetStatements("""
                        {
                          "execution.checkpointing.interval": "30s",
                          "table.exec.source.idle-timeout": "5s",
                          "quoted'key": "quoted'value"
                        }
                        """, new ObjectMapper()));
    }

    @Test
    void ignoresEmptyAdvancedFlinkConfig() {
        assertEquals(List.of(),
                SqlGatewayFlinkJobSubmitter.flinkConfigSetStatements("{}", new ObjectMapper()));
    }

    @Test
    void rejectsSelectOnlyStreamingJobBeforeOpeningGatewaySession() {
        SqlGatewayFlinkJobSubmitter submitter = new SqlGatewayFlinkJobSubmitter(null, null, null);
        FlinkCluster cluster = new FlinkCluster();
        cluster.setGatewayAddress("http://sql-gateway:8083");
        Job job = new Job();
        job.setId(183L);
        job.setJobType("SQL");
        job.setContent("SET 'execution.runtime-mode' = 'STREAMING'; SELECT * FROM source_table");

        assertThatThrownBy(() -> submitter.submit(job, cluster))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("不能只包含 SELECT")
                .hasMessageContaining("INSERT INTO ... SELECT");
    }
}
