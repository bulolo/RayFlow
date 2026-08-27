package com.rayflow.server.service.submit;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertEquals;

class SqlGatewayFlinkJobSubmitterTest {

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
        FlinkJob job = new FlinkJob();
        job.setId(183L);
        job.setJobType("SQL");
        job.setContent("SET 'execution.runtime-mode' = 'STREAMING'; SELECT * FROM source_table");

        assertThatThrownBy(() -> submitter.submit(job, cluster))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("不能只包含 SELECT")
                .hasMessageContaining("INSERT INTO ... SELECT");
    }
}
