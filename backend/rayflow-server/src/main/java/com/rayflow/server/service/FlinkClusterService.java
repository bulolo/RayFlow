package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.flink.client.FlinkRestClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Flink 集群服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkClusterService extends ServiceImpl<FlinkClusterMapper, FlinkCluster> {

    @Value("${rayflow.flink.rest-connect-timeout-ms:3000}")
    private int connectTimeoutMs;

    @Value("${rayflow.flink.rest-read-timeout-ms:10000}")
    private int readTimeoutMs;

    /**
     * 检查集群连通性
     */
    public boolean checkCluster(Long id) {
        FlinkCluster cluster = this.getById(id);
        if (cluster == null) {
            return false;
        }
        log.info("Cluster check: id={}, address={}", id, cluster.getAddress());
        return new FlinkRestClient(cluster.getAddress(), connectTimeoutMs, readTimeoutMs).isHealthy();
    }
}
