package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.JobGroup;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface JobGroupMapper extends BaseMapper<JobGroup> {

    @Insert("""
            INSERT INTO rf_job_group (tenant_id, group_path, created_by, created_at, updated_at)
            VALUES (#{tenantId}, #{groupPath}, #{createdBy}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT (tenant_id, group_path) DO NOTHING
            """)
    int insertIfAbsent(@Param("tenantId") Long tenantId,
                       @Param("groupPath") String groupPath,
                       @Param("createdBy") Long createdBy);
}
