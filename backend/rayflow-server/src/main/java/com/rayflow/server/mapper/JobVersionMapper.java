package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.JobVersion;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

@Mapper
public interface JobVersionMapper extends BaseMapper<JobVersion> {

    /**
     * 自动版本保留清理使用物理删除，避免过期快照（尤其是 snapshot_json）长期占用数据库。
     * 仍被执行历史引用的版本不会物理删除，以保留历史关联。
     */
    @Delete("""
            <script>
            DELETE FROM rf_job_version
            WHERE tenant_id = #{tenantId}
              AND job_id = #{jobId}
              AND id IN
              <foreach collection="ids" item="id" open="(" separator="," close=")">
                #{id}
              </foreach>
              AND NOT EXISTS (
                SELECT 1 FROM rf_job_execution e
                WHERE e.version_id = rf_job_version.id
              )
            </script>
            """)
    int hardDeleteByIds(
            @Param("tenantId") Long tenantId,
            @Param("jobId") Long jobId,
            @Param("ids") Collection<Long> ids);

    @Select("""
            <script>
            SELECT DISTINCT ON (job_id)
                   id, job_id, version_no, version_name,
                   image_uri, image_publish_status, image_build_task_id
            FROM rf_job_version
            WHERE tenant_id = #{tenantId}
              AND deleted = 0
              AND job_id IN
              <foreach collection="jobIds" item="jobId" open="(" separator="," close=")">
                #{jobId}
              </foreach>
            ORDER BY job_id, version_no DESC, id DESC
            </script>
            """)
    List<JobVersion> selectLatestSummaries(
            @Param("tenantId") Long tenantId,
            @Param("jobIds") Collection<Long> jobIds);
}
