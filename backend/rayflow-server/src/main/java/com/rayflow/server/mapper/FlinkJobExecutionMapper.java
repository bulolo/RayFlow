package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.FlinkJobExecution;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface FlinkJobExecutionMapper extends BaseMapper<FlinkJobExecution> {

    @Update("""
            UPDATE rf_flink_job_execution
               SET cleanup_status = 'CLEANING',
                   cleanup_attempts = cleanup_attempts + 1,
                   cleanup_claimed_at = CURRENT_TIMESTAMP,
                   updated_at = CURRENT_TIMESTAMP
             WHERE id = #{id}
               AND deleted = 0
               AND cleanup_after <= CURRENT_TIMESTAMP
               AND (
                    cleanup_status IN ('PENDING', 'FAILED')
                    OR (cleanup_status = 'CLEANING'
                        AND cleanup_claimed_at < CURRENT_TIMESTAMP - INTERVAL '5 minutes')
               )
            """)
    int claimCleanup(@Param("id") Long id);
}
