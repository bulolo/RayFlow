package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.model.dto.TenantRequest;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.TenantUser;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class TenantService extends ServiceImpl<TenantMapper, Tenant> {

    private final TenantUserService tenantUserService;

    public List<Tenant> listMyTenants(Long userId) {
        return lambdaQuery()
                .inSql(Tenant::getId, "SELECT tenant_id FROM rf_tenant_user WHERE deleted = 0 AND user_id = " + userId)
                .orderByAsc(Tenant::getId)
                .list();
    }

    public Tenant getRequiredById(Long id) {
        Tenant tenant = getById(id);
        if (tenant == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return tenant;
    }

    public Tenant resolveTenantForUser(Long userId, String slug) {
        List<Tenant> tenants = listMyTenants(userId);
        if (tenants.isEmpty()) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "当前账号尚未加入任何组织");
        }
        if (slug == null || slug.isBlank()) {
            return tenants.get(0);
        }
        return tenants.stream()
                .filter(item -> slug.equals(item.getTenantSlug()))
                .findFirst()
                .orElseThrow(() -> new BusinessException(ResultCode.FORBIDDEN.getCode(), "无权访问当前组织"));
    }

    @Transactional
    public Tenant createTenant(TenantRequest request, Long operatorUserId) {
        validateUnique(request.getTenantName(), request.getTenantSlug(), null);
        Tenant tenant = new Tenant();
        tenant.setTenantName(request.getTenantName().trim());
        tenant.setTenantSlug(request.getTenantSlug().trim());
        tenant.setStatus(normalizeStatus(request.getStatus()));
        tenant.setDescription(request.getDescription());
        save(tenant);

        TenantUser membership = new TenantUser();
        membership.setTenantId(tenant.getId());
        membership.setUserId(operatorUserId);
        membership.setTenantRole("ADMIN");
        tenantUserService.save(membership);
        return tenant;
    }

    public Tenant updateTenant(Long id, TenantRequest request) {
        Tenant tenant = getRequiredById(id);
        validateUnique(request.getTenantName(), request.getTenantSlug(), id);
        tenant.setTenantName(request.getTenantName().trim());
        tenant.setTenantSlug(request.getTenantSlug().trim());
        tenant.setStatus(normalizeStatus(request.getStatus()));
        tenant.setDescription(request.getDescription());
        updateById(tenant);
        return tenant;
    }

    public void deleteTenant(Long id) {
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    private void validateUnique(String tenantName, String tenantSlug, Long currentId) {
        long sameName = lambdaQuery()
                .eq(Tenant::getTenantName, tenantName.trim())
                .ne(currentId != null, Tenant::getId, currentId)
                .count();
        if (sameName > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "组织名称已存在");
        }

        long sameSlug = lambdaQuery()
                .eq(Tenant::getTenantSlug, tenantSlug.trim())
                .ne(currentId != null, Tenant::getId, currentId)
                .count();
        if (sameSlug > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "组织标识已存在");
        }
    }

    private static String normalizeStatus(String status) {
        return status == null || status.isBlank() ? "ACTIVE" : status.trim().toUpperCase();
    }
}
