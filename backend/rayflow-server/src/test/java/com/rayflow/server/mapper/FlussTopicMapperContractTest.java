package com.rayflow.server.mapper;

import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertTrue;

class FlussTopicMapperContractTest {

    @Test
    void topicStatsAreScopedToTenantClusterAndActiveRows() throws NoSuchMethodException {
        Select select = FlussTopicMapper.class
                .getMethod("selectStats", Long.class, Long.class)
                .getAnnotation(Select.class);
        String sql = String.join(" ", Arrays.asList(select.value())).toLowerCase();

        assertTrue(sql.contains("tenant_id = #{tenantid}"));
        assertTrue(sql.contains("cluster_id = #{clusterid}"));
        assertTrue(sql.contains("deleted = 0"));
    }
}
