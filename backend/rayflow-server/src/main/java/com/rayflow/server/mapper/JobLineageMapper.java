package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.JobLineage;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface JobLineageMapper extends BaseMapper<JobLineage> {
    @Delete("DELETE FROM rf_job_lineage WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int deleteForJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Select("SELECT * FROM rf_job_lineage WHERE job_id = #{jobId} AND tenant_id = #{tenantId} ORDER BY statement_index, source_table, target_table")
    List<JobLineage> listForJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Select("SELECT * FROM rf_job_lineage WHERE tenant_id = #{tenantId} ORDER BY job_id, statement_index, source_table, target_table")
    List<JobLineage> listForTenant(@Param("tenantId") Long tenantId);
}
