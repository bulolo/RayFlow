package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface SchedulerNodeExecutionMapper extends BaseMapper<SchedulerNodeExecution> {

    @Update("UPDATE rf_scheduler_node_execution SET job_id = NULL WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int detachJobReferences(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);
}
