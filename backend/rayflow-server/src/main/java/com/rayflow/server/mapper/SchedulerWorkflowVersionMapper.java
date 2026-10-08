package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.Collection;

@Mapper
public interface SchedulerWorkflowVersionMapper extends BaseMapper<SchedulerWorkflowVersion> {

    @Delete("""
            <script>
            DELETE FROM rf_scheduler_workflow_version v
             WHERE v.workflow_id = #{workflowId}
               AND v.tenant_id = #{tenantId}
               AND v.id IN
               <foreach collection="versionIds" item="versionId" open="(" separator="," close=")">
                   #{versionId}
               </foreach>
               AND NOT EXISTS (
                   SELECT 1 FROM rf_scheduler_execution e WHERE e.version_id = v.id
               )
            </script>
            """)
    int hardDeleteUnreferencedVersions(
            @Param("workflowId") Long workflowId,
            @Param("tenantId") Long tenantId,
            @Param("versionIds") Collection<Long> versionIds);

    @Delete("""
            DELETE FROM rf_scheduler_workflow_version v
             WHERE v.workflow_id = #{workflowId}
               AND v.tenant_id = #{tenantId}
               AND v.deleted = 1
               AND NOT EXISTS (
                   SELECT 1 FROM rf_scheduler_execution e WHERE e.version_id = v.id
               )
            """)
    int hardDeleteExpiredUnreferencedVersions(
            @Param("workflowId") Long workflowId,
            @Param("tenantId") Long tenantId);
}
