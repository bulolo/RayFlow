package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

@Mapper
public interface JobVersionMapper extends BaseMapper<JobVersion> {

    @Delete("DELETE FROM rf_job_version WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int hardDeleteByJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Select("""
            SELECT id, job_id, image_uri, image_digest, image_publish_status, image_build_task_id,
                   tenant_id, deleted
              FROM rf_job_version
             WHERE job_id = #{jobId} AND tenant_id = #{tenantId}
            """)
    List<JobVersion> selectAllForJobDeletion(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Select("""
            SELECT COUNT(*)
              FROM rf_job_version
             WHERE tenant_id = #{tenantId}
               AND deleted = 0
               AND snapshot_json::jsonb ->> 'starrocksConnectionId' = CAST(#{connectionId} AS TEXT)
            """)
    long countActiveStarRocksConnectionReferences(
            @Param("tenantId") Long tenantId,
            @Param("connectionId") Long connectionId);

    @Select("""
            SELECT EXISTS (
                SELECT 1 FROM rf_job_version
                 WHERE tenant_id = #{tenantId} AND deleted = 0
                   AND snapshot_json::jsonb ->> 'dataSourceConnectionId' = CAST(#{connectionId} AS TEXT)
            )
            """)
    boolean hasDataSourceReference(@Param("tenantId") Long tenantId, @Param("connectionId") Long connectionId);

    @Select("""
            SELECT COUNT(*)
              FROM rf_job_version
             WHERE job_id <> #{jobId}
               AND deleted = 0
               AND (image_uri = #{imageUri} OR image_digest = #{imageDigest})
            """)
    long countActiveImageReferences(
            @Param("jobId") Long jobId,
            @Param("imageUri") String imageUri,
            @Param("imageDigest") String imageDigest);

    @Select("""
            SELECT COUNT(*)
              FROM rf_job_version
             WHERE id <> #{versionId}
               AND deleted = 0
               AND (image_uri = #{imageUri} OR image_digest = #{imageDigest})
            """)
    long countActiveImageReferencesExcludingVersion(
            @Param("versionId") Long versionId,
            @Param("imageUri") String imageUri,
            @Param("imageDigest") String imageDigest);

    @Select("""
            SELECT v.id, v.job_id, v.image_uri, v.image_digest, v.image_publish_status,
                   v.image_build_task_id, v.tenant_id, v.deleted
              FROM rf_job_version v
             WHERE v.job_id = #{jobId}
               AND v.tenant_id = #{tenantId}
               AND v.deleted = 1
               AND NOT EXISTS (
                   SELECT 1 FROM rf_job_execution e
                    WHERE e.version_id = v.id
                      AND (e.deleted = 0 OR e.status IS NULL OR e.status NOT IN
            """ + FlinkExecutionStatus.TERMINAL_SQL_VALUES + """
                      )
               )
            """)
    List<JobVersion> selectDeletedUnreferencedVersions(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Select("""
            SELECT DISTINCT version_id
              FROM rf_job_execution
             WHERE job_id = #{jobId}
               AND tenant_id = #{tenantId}
               AND (status IS NULL OR status NOT IN
            """ + FlinkExecutionStatus.TERMINAL_SQL_VALUES + """
               )
               AND version_id IS NOT NULL
            """)
    List<Long> selectActiveExecutionVersionIds(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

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
                  AND (e.deleted = 0 OR e.status IS NULL OR e.status NOT IN
            """ + FlinkExecutionStatus.TERMINAL_SQL_VALUES + """
                  )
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
