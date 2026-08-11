package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.FlussTopic;
import com.rayflow.server.model.response.resource.FlussTopicStatsResponse;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface FlussTopicMapper extends BaseMapper<FlussTopic> {

    @Select("""
            SELECT COUNT(*) AS topic_count,
                   COUNT(DISTINCT namespace_name) FILTER (WHERE namespace_name IS NOT NULL AND namespace_name != '') AS namespace_count,
                   COALESCE(SUM(bucket_count), 0) AS bucket_count,
                   COALESCE(SUM(replication_factor), 0) AS replica_count
            FROM rf_fluss_topic
            WHERE tenant_id = #{tenantId}
              AND cluster_id = #{clusterId}
              AND deleted = 0
            """)
    FlussTopicStatsResponse selectStats(@Param("tenantId") Long tenantId, @Param("clusterId") Long clusterId);
}
