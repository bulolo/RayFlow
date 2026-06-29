package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * Flink 集群服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkClusterService extends ServiceImpl<FlinkClusterMapper, FlinkCluster> {

    /**
     * 检查集群连通性
     */
    public boolean checkCluster(Long id) {
        FlinkCluster cluster = this.getById(id);
        if (cluster == null) {
            return false;
        }
        // TODO: 调用 Flink REST API 检查集群状态
        log.info("Cluster check: id={}, address={}", id, cluster.getAddress());
        return true;
    }
}
