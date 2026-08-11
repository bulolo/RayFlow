package com.rayflow.server.mapper;

import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collection;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkJobVersionMapperContractTest {

    @Test
    void latestVersionSummaryQueryDoesNotLoadLargePayloadColumns() throws NoSuchMethodException {
        Select select = FlinkJobVersionMapper.class
                .getMethod("selectLatestSummaries", Long.class, Collection.class)
                .getAnnotation(Select.class);
        String sql = String.join(" ", Arrays.asList(select.value())).toLowerCase();

        assertTrue(sql.contains("distinct on (job_id)"));
        assertFalse(sql.contains("snapshot_json"));
        assertFalse(sql.contains("image_publish_log"));
    }
}
