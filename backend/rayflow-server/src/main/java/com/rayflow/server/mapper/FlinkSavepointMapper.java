package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.FlinkSavepoint;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface FlinkSavepointMapper extends BaseMapper<FlinkSavepoint> {

    @Delete("DELETE FROM rf_flink_savepoint WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int hardDeleteByJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Delete("""
            DELETE FROM rf_flink_savepoint
             WHERE job_id = #{jobId}
               AND tenant_id = #{tenantId}
               AND status IN ('COMPLETED', 'FAILED')
               AND id NOT IN (
                   SELECT id FROM rf_flink_savepoint
                    WHERE job_id = #{jobId}
                      AND tenant_id = #{tenantId}
                      AND deleted = 0
                      AND status IN ('COMPLETED', 'FAILED')
                    ORDER BY id DESC
                    LIMIT #{retention}
               )
            """)
    int hardDeleteExpiredTerminalByJob(
            @Param("jobId") Long jobId,
            @Param("tenantId") Long tenantId,
            @Param("retention") int retention);
}
