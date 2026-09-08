package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.FlinkJob;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface FlinkJobMapper extends BaseMapper<FlinkJob> {

    @Update("""
            UPDATE rf_job
            SET job_group = CASE
                    WHEN job_group = #{source} THEN #{target}
                    WHEN #{target} = '' THEN substring(job_group FROM char_length(#{source}) + 2)
                    ELSE concat(#{target}, '/', substring(job_group FROM char_length(#{source}) + 2))
                END,
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = #{tenantId}
              AND project_id = #{projectId}
              AND (job_group = #{source}
                   OR left(job_group, char_length(#{source}) + 1) = concat(#{source}, '/'))
            """)
    int moveGroup(@Param("tenantId") Long tenantId,
                  @Param("projectId") Long projectId,
                  @Param("source") String source,
                  @Param("target") String target);
}
