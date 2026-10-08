package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface SchedulerWorkflowNodeMapper extends BaseMapper<SchedulerWorkflowNode> {

    @Update("UPDATE rf_scheduler_workflow_node SET job_id = NULL WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int detachJobReferences(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);
}
