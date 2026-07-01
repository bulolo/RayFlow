package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.TenantRequest;
import com.rayflow.server.model.dto.TenantResponse;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Locale;

@RestController
@RequiredArgsConstructor
public class TenantController {

    private final TenantService tenantService;
    private final TenantAccessService tenantAccessService;

    @Tag(name = "Tenant Management")
    @Operation(summary = "获取当前用户的组织列表", operationId = "listMyTenants")
    @GetMapping("/api/tenants/my")
    public R<PageResponse<TenantResponse>> myTenants(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String keyword) {
        User user = tenantAccessService.requireCurrentUser();
        return R.ok(PageResponse.of(filterTenants(tenantService.listMyTenants(user.getId()).stream().map(TenantResponse::from).toList(), keyword), isPager, page, size));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "获取平台组织列表", operationId = "listPlatformTenants")
    @GetMapping("/api/platform/tenants")
    public R<PageResponse<TenantResponse>> listPlatformTenants(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String keyword) {
        tenantAccessService.requirePlatformAdmin();
        return R.ok(PageResponse.of(filterTenants(tenantService.list().stream().map(TenantResponse::from).toList(), keyword), isPager, page, size));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "创建平台组织", operationId = "createPlatformTenant")
    @PostMapping("/api/platform/tenants")
    public R<TenantResponse> createPlatformTenant(@Valid @RequestBody TenantRequest request) {
        User user = tenantAccessService.requireCurrentUser();
        tenantAccessService.requirePlatformAdmin();
        Tenant tenant = tenantService.createTenant(request, user.getId());
        return R.ok(TenantResponse.from(tenant));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "更新平台组织", operationId = "updatePlatformTenant")
    @PutMapping("/api/platform/tenants/{id}")
    public R<TenantResponse> updatePlatformTenant(@PathVariable Long id, @Valid @RequestBody TenantRequest request) {
        tenantAccessService.requirePlatformAdmin();
        return R.ok(TenantResponse.from(tenantService.updateTenant(id, request)));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "删除平台组织", operationId = "deletePlatformTenant")
    @DeleteMapping("/api/platform/tenants/{id}")
    public R<Void> deletePlatformTenant(@PathVariable Long id) {
        tenantAccessService.requirePlatformAdmin();
        tenantService.deleteTenant(id);
        return R.ok();
    }

    private static List<TenantResponse> filterTenants(List<TenantResponse> tenants, String keyword) {
        if (!StringUtils.hasText(keyword)) {
            return tenants;
        }
        String normalized = keyword.trim().toLowerCase(Locale.ROOT);
        return tenants.stream()
                .filter(tenant -> contains(tenant.getTenantName(), normalized)
                        || contains(tenant.getTenantSlug(), normalized)
                        || contains(tenant.getDescription(), normalized)
                        || contains(tenant.getStatus(), normalized))
                .toList();
    }

    private static boolean contains(String value, String keyword) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(keyword);
    }
}
