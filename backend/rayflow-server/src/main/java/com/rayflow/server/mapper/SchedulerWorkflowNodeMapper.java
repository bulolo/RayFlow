package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Result;
import org.apache.ibatis.annotations.Results;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface SchedulerWorkflowNodeMapper extends BaseMapper<SchedulerWorkflowNode> {

    @Results({
            @Result(property = "jobId", column = "jobId"),
            @Result(property = "workflowName", column = "workflowName")
    })
    @Select("""
            <script>
            SELECT DISTINCT n.job_id AS "jobId", w.workflow_name AS "workflowName"
              FROM rf_scheduler_workflow_node n
              JOIN rf_scheduler_workflow w ON w.id = n.workflow_id
             WHERE n.tenant_id = #{tenantId}
               AND n.deleted = 0
               AND w.tenant_id = #{tenantId}
               AND w.deleted = 0
               AND n.job_id IN
               <foreach collection='jobIds' item='jobId' open='(' separator=',' close=')'>#{jobId}</foreach>
             ORDER BY n.job_id, w.workflow_name
            </script>
            """)
    List<SchedulerWorkflowNode> selectWorkflowReferences(
            @Param("jobIds") List<Long> jobIds,
            @Param("tenantId") Long tenantId);

    @Update("UPDATE rf_scheduler_workflow_node SET job_id = NULL WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int detachJobReferences(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);
}
