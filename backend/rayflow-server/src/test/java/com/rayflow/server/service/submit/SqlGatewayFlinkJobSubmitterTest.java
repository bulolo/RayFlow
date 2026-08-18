package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SqlGatewayFlinkJobSubmitterTest {

    @Test
    void rejectsSelectOnlyStreamingJobBeforeOpeningGatewaySession() {
        SqlGatewayFlinkJobSubmitter submitter = new SqlGatewayFlinkJobSubmitter(null, null);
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
