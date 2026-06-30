package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlussTopicMapper;
import com.rayflow.server.model.entity.FlussCatalog;
import com.rayflow.server.model.entity.FlussTopic;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * Fluss Topic 服务
 */
@Service
@RequiredArgsConstructor
public class FlussTopicService extends ServiceImpl<FlussTopicMapper, FlussTopic> {

    private final TenantAccessService tenantAccessService;
    private final FlussCatalogService flussCatalogService;

    public List<FlussTopic> listTopics(Long catalogId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        if (catalogId != null) {
            FlussCatalog catalog = flussCatalogService.getRequired(catalogId);
            return lambdaQuery()
                    .eq(FlussTopic::getTenantId, tenantId)
                    .eq(FlussTopic::getCatalogId, catalog.getId())
                    .orderByDesc(FlussTopic::getId)
                    .list();
        }
        return lambdaQuery()
                .eq(FlussTopic::getTenantId, tenantId)
                .orderByDesc(FlussTopic::getId)
                .list();
    }

    public FlussTopic getRequired(Long id) {
        FlussTopic topic = lambdaQuery()
                .eq(FlussTopic::getId, id)
                .eq(FlussTopic::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (topic == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return topic;
    }

    public void createTopic(FlussTopic topic) {
        FlussCatalog catalog = flussCatalogService.getRequired(topic.getCatalogId());
        topic.setCatalogId(catalog.getId());
        topic.setTenantId(tenantAccessService.requireCurrentTenantId());
        save(topic);
    }

    public void updateTopic(Long id, FlussTopic topic) {
        FlussTopic existing = getRequired(id);
        FlussCatalog catalog = flussCatalogService.getRequired(topic.getCatalogId());
        topic.setId(existing.getId());
        topic.setCatalogId(catalog.getId());
        topic.setTenantId(existing.getTenantId());
        updateById(topic);
    }

    public void deleteTopic(Long id) {
        getRequired(id);
        removeById(id);
    }
}
