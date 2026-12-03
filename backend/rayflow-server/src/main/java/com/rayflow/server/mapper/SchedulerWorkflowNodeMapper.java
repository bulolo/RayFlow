package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import org.apache.ibatis.annotations.Arg;
import org.apache.ibatis.annotations.ConstructorArgs;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface SchedulerWorkflowNodeMapper extends BaseMapper<SchedulerWorkflowNode> {

    @ConstructorArgs({
            @Arg(column = "job_id", javaType = Long.class),
            @Arg(column = "workflow_id", javaType = Long.class),
            @Arg(column = "workflow_name", javaType = String.class),
            @Arg(column = "cron", javaType = String.class),
            @Arg(column = "period", javaType = String.class),
            @Arg(column = "status", javaType = String.class),
            @Arg(column = "next_run_time", javaType = LocalDateTime.class)
    })
    @Select("""
            <script>
            SELECT DISTINCT n.job_id, w.id AS workflow_id, w.workflow_name,
                   w.cron, w.period, w.status, w.next_run_time
              FROM rf_scheduler_workflow_node n
              JOIN rf_scheduler_workflow w ON w.id = n.workflow_id
             WHERE n.tenant_id = #{tenantId}
               AND n.deleted = 0
               AND w.tenant_id = #{tenantId}
               AND w.deleted = 0
               AND n.job_id IN
               <foreach collection='jobIds' item='jobId' open='(' separator=',' close=')'>#{jobId}</foreach>
             ORDER BY n.job_id, w.workflow_name, w.id
            </script>
            """)
    List<WorkflowReferenceRow> selectWorkflowReferences(
            @Param("jobIds") List<Long> jobIds,
            @Param("tenantId") Long tenantId);

    record WorkflowReferenceRow(Long jobId, Long workflowId, String workflowName, String cron,
                                String period, String status, LocalDateTime nextRunTime) {
    }

    @Update("UPDATE rf_scheduler_workflow_node SET job_id = NULL WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int detachJobReferences(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);
}
