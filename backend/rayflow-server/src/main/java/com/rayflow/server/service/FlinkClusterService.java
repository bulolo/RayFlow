package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.flink.client.FlinkRestClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * Flink 集群服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkClusterService extends ServiceImpl<FlinkClusterMapper, FlinkCluster> {

    private final TenantAccessService tenantAccessService;

    @Value("${rayflow.flink.rest-connect-timeout-ms:3000}")
    private int connectTimeoutMs;

    @Value("${rayflow.flink.rest-read-timeout-ms:10000}")
    private int readTimeoutMs;

    public List<FlinkCluster> listCurrentTenantClusters() {
        return lambdaQuery()
                .eq(FlinkCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(FlinkCluster::getId)
                .list();
    }

    public FlinkCluster getRequired(Long id) {
        FlinkCluster cluster = lambdaQuery()
                .eq(FlinkCluster::getId, id)
                .eq(FlinkCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (cluster == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return cluster;
    }

    public void createCluster(FlinkCluster cluster) {
        cluster.setTenantId(tenantAccessService.requireCurrentTenantId());
        save(cluster);
    }

    public void updateCluster(Long id, FlinkCluster cluster) {
        FlinkCluster existing = getRequired(id);
        cluster.setId(existing.getId());
        cluster.setTenantId(existing.getTenantId());
        updateById(cluster);
    }

    public void deleteCluster(Long id) {
        getRequired(id);
        removeById(id);
    }

    /**
     * 检查集群连通性
     */
    public boolean checkCluster(Long id) {
        FlinkCluster cluster = getRequired(id);
        log.info("Cluster check: id={}, address={}", id, cluster.getAddress());
        boolean healthy;
        try {
            healthy = new FlinkRestClient(cluster.getAddress(), connectTimeoutMs, readTimeoutMs).isHealthy();
        } catch (Exception e) {
            healthy = false;
            log.warn("Cluster check failed: id={}, address={}, error={}", id, cluster.getAddress(), e.getMessage());
        }
        cluster.setStatus(healthy ? "RUNNING" : "UNREACHABLE");
        updateById(cluster);
        return healthy;
    }
}
