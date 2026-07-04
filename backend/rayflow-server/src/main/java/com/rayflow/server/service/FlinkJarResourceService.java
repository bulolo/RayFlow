package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJarResourceMapper;
import com.rayflow.server.model.entity.FlinkJarResource;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class FlinkJarResourceService extends ServiceImpl<FlinkJarResourceMapper, FlinkJarResource> {

    private final TenantAccessService tenantAccessService;

    public List<FlinkJarResource> listCurrentTenantResources() {
        return buildTenantResourceQuery().list();
    }

    public IPage<FlinkJarResource> pageCurrentTenantResources(Page<FlinkJarResource> page) {
        return buildTenantResourceQuery().page(page);
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<FlinkJarResource> buildTenantResourceQuery() {
        return lambdaQuery()
                .eq(FlinkJarResource::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(FlinkJarResource::getId);
    }

    public FlinkJarResource getRequired(Long id) {
        FlinkJarResource resource = lambdaQuery()
                .eq(FlinkJarResource::getId, id)
                .eq(FlinkJarResource::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (resource == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return resource;
    }

    public void createResource(FlinkJarResource resource) {
        normalize(resource);
        validateUnique(resource, null);
        resource.setTenantId(tenantAccessService.requireCurrentTenantId());
        save(resource);
    }

    public void updateResource(Long id, FlinkJarResource resource) {
        FlinkJarResource existing = getRequired(id);
        resource.setId(existing.getId());
        resource.setTenantId(existing.getTenantId());
        normalize(resource);
        validateUnique(resource, id);
        updateById(resource);
    }

    public void deleteResource(Long id) {
        getRequired(id);
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    public List<String> resolveActiveStorageUrisForTenant(String dependencyRefs, Long tenantId) {
        Set<Long> resourceIds = parseDependencyRefs(dependencyRefs);
        if (resourceIds.isEmpty()) {
            return List.of();
        }
        List<FlinkJarResource> resources = lambdaQuery()
                .eq(FlinkJarResource::getTenantId, tenantId)
                .eq(FlinkJarResource::getStatus, "ACTIVE")
                .in(FlinkJarResource::getId, resourceIds)
                .list();
        if (resources.size() != resourceIds.size()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "依赖 JAR 资源不存在或未启用");
        }
        return resources.stream()
                .map(FlinkJarResource::getStorageUri)
                .filter(StringUtils::hasText)
                .toList();
    }

    private static Set<Long> parseDependencyRefs(String dependencyRefs) {
        Set<Long> resourceIds = new LinkedHashSet<>();
        if (!StringUtils.hasText(dependencyRefs)) {
            return resourceIds;
        }
        for (String part : dependencyRefs.split(",")) {
            String trimmed = part.trim();
            if (!StringUtils.hasText(trimmed)) {
                continue;
            }
            try {
                resourceIds.add(Long.parseLong(trimmed));
            } catch (NumberFormatException e) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "依赖资源引用必须是 JAR 资源 ID，多个用逗号分隔");
            }
        }
        return resourceIds;
    }

    private void validateUnique(FlinkJarResource resource, Long currentId) {
        Long duplicateCount = lambdaQuery()
                .eq(FlinkJarResource::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJarResource::getResourceName, resource.getResourceName())
                .eq(FlinkJarResource::getResourceVersion, resource.getResourceVersion())
                .ne(currentId != null, FlinkJarResource::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink JAR 资源名称和版本已存在");
        }
    }

    private static void normalize(FlinkJarResource resource) {
        if (resource.getResourceVersion() == null || resource.getResourceVersion().isBlank()) {
            resource.setResourceVersion("1.0.0");
        }
        if (resource.getCompatibleFlinkVersion() == null || resource.getCompatibleFlinkVersion().isBlank()) {
            resource.setCompatibleFlinkVersion("2.x");
        }
        if (resource.getStorageType() == null || resource.getStorageType().isBlank()) {
            resource.setStorageType("LOCAL");
        }
        if (resource.getBindingScope() == null || resource.getBindingScope().isBlank()) {
            resource.setBindingScope("JOB");
        }
        if (resource.getStatus() == null || resource.getStatus().isBlank()) {
            resource.setStatus("ACTIVE");
        }
    }
}
