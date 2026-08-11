package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.FlinkJobVersion;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

@Mapper
public interface FlinkJobVersionMapper extends BaseMapper<FlinkJobVersion> {

    @Select("""
            <script>
            SELECT DISTINCT ON (job_id)
                   id, job_id, version_no, version_name,
                   image_uri, image_publish_status, image_build_task_id
            FROM rf_flink_job_version
            WHERE tenant_id = #{tenantId}
              AND deleted = 0
              AND job_id IN
              <foreach collection="jobIds" item="jobId" open="(" separator="," close=")">
                #{jobId}
              </foreach>
            ORDER BY job_id, version_no DESC, id DESC
            </script>
            """)
    List<FlinkJobVersion> selectLatestSummaries(
            @Param("tenantId") Long tenantId,
            @Param("jobIds") Collection<Long> jobIds);
}
