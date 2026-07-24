package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.KafkaClusterMapper;
import com.rayflow.server.model.entity.KafkaCluster;
import com.rayflow.server.model.enums.ResourceStatus;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@RequiredArgsConstructor
public class KafkaClusterService extends ServiceImpl<KafkaClusterMapper, KafkaCluster> {

    private final TenantAccessService tenantAccessService;

    public List<KafkaCluster> listCurrentTenantClusters() {
        return buildTenantClusterQuery().list();
    }

    public IPage<KafkaCluster> pageCurrentTenantClusters(Page<KafkaCluster> page) {
        return buildTenantClusterQuery().page(page);
    }

    public KafkaCluster getRequired(Long id) {
        KafkaCluster cluster = lambdaQuery()
                .eq(KafkaCluster::getId, id)
                .eq(KafkaCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (cluster == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return cluster;
    }

    public void createCluster(KafkaCluster cluster) {
        normalizeSecurityFields(cluster);
        validateCluster(cluster, null);
        cluster.setTenantId(tenantAccessService.requireCurrentTenantId());
        cluster.setConnectionStatus("UNTESTED");
        save(cluster);
    }

    public void updateCluster(Long id, KafkaCluster cluster) {
        KafkaCluster existing = getRequired(id);
        cluster.setId(existing.getId());
        cluster.setTenantId(existing.getTenantId());
        cluster.setConnectionStatus(existing.getConnectionStatus());
        normalizeSecurityFields(cluster);
        if (requiresSasl(cluster) && (cluster.getPassword() == null || cluster.getPassword().isBlank())) {
            cluster.setPassword(existing.getPassword());
        }
        validateCluster(cluster, id);
        updateById(cluster);
    }

    public void deleteCluster(Long id) {
        getRequired(id);
        removeById(id);
    }

    public void updateConnectionStatus(Long id, boolean ok) {
        KafkaCluster cluster = getRequired(id);
        String nextStatus = ok ? ResourceStatus.ACTIVE.value() : ResourceStatus.UNREACHABLE.value();
        if (!nextStatus.equals(cluster.getConnectionStatus())) {
            cluster.setConnectionStatus(nextStatus);
            updateById(cluster);
        }
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<KafkaCluster> buildTenantClusterQuery() {
        return lambdaQuery()
                .eq(KafkaCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(KafkaCluster::getId);
    }

    private void validateCluster(KafkaCluster cluster, Long currentId) {
        Long duplicateCount = lambdaQuery()
                .eq(KafkaCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(KafkaCluster::getClusterName, cluster.getClusterName())
                .ne(currentId != null, KafkaCluster::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kafka 集群名称已存在");
        }
    }

    private void normalizeSecurityFields(KafkaCluster cluster) {
        if (cluster.getSecurityProtocol() == null || cluster.getSecurityProtocol().isBlank()) {
            cluster.setSecurityProtocol("PLAINTEXT");
        }
        if (!requiresSasl(cluster)) {
            cluster.setSaslMechanism(null);
            cluster.setUsername(null);
            cluster.setPassword(null);
        }
    }

    private boolean requiresSasl(KafkaCluster cluster) {
        return cluster.getSecurityProtocol() != null
                && cluster.getSecurityProtocol().toUpperCase().startsWith("SASL_");
    }
}
