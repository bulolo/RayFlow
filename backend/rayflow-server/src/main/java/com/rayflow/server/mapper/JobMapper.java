package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.Job;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface JobMapper extends BaseMapper<Job> {

    @Select("""
            <script>
            SELECT id, job_name, job_type, args,
                   CASE WHEN job_type IN ('SQL', 'STARROCKS_SQL') THEN content END AS content
              FROM rf_job
             WHERE tenant_id = #{tenantId}
               AND deleted = 0
               AND job_type IN
               <foreach collection="jobTypes" item="type" open="(" close=")" separator=",">#{type}</foreach>
               AND (strpos(args, concat('$', '{')) > 0
                    OR (job_type IN ('SQL', 'STARROCKS_SQL') AND strpos(content, concat('$', '{')) > 0))
             ORDER BY job_name, id
            </script>
            """)
    List<Job> listVariableReferenceSources(@Param("tenantId") Long tenantId, @Param("jobTypes") List<String> jobTypes);

    @Delete("DELETE FROM rf_job WHERE id = #{jobId} AND tenant_id = #{tenantId}")
    int hardDeleteById(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Update("""
            UPDATE rf_job
               SET starrocks_connection_id = NULL,
                   updated_at = CURRENT_TIMESTAMP
             WHERE tenant_id = #{tenantId}
               AND starrocks_connection_id = #{connectionId}
            """)
    int clearStarRocksConnectionReferences(@Param("tenantId") Long tenantId,
                                          @Param("connectionId") Long connectionId);

    @Update("""
            UPDATE rf_job
            SET job_group = CASE
                    WHEN job_group = #{source} THEN #{target}
                    WHEN #{target} = '' THEN substring(job_group FROM char_length(#{source}) + 2)
                    ELSE concat(#{target}, '/', substring(job_group FROM char_length(#{source}) + 2))
                END,
                updated_by = #{updatedBy},
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = #{tenantId}
              AND (job_group = #{source}
                   OR left(job_group, char_length(#{source}) + 1) = concat(#{source}, '/'))
            """)
    int moveGroup(@Param("tenantId") Long tenantId,
                  @Param("source") String source,
                  @Param("target") String target,
                  @Param("updatedBy") Long updatedBy);
}
