package com.rayflow.server.mapper;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface FlinkCheckpointHistoryMapper {

    @Delete("DELETE FROM rf_flink_checkpoint_history WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int hardDeleteByJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);
}
