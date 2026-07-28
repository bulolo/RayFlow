package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.model.request.tenant.TenantRequest;
import com.rayflow.server.model.response.tenant.TenantResponse;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.security.RequirePlatformAdmin;
import com.rayflow.server.security.RequireLicenseFeature;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
public class TenantController {

    private final TenantService tenantService;
    private final TenantAccessService tenantAccessService;

    @Tag(name = "Tenant Management")
    @Operation(summary = "获取当前用户的工作空间列表", operationId = "listMyTenants")
    @GetMapping("/api/tenants/my")
    public R<PageResponse<TenantResponse>> myTenants(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        User user = tenantAccessService.requireCurrentUser();
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(tenantService.listMyTenantResponses(user.getId(), keyword)));
        }
        IPage<TenantResponse> tenants = tenantService.pageMyTenantResponses(
                user.getId(),
                pagination.toPage(),
                keyword
        );
        return R.ok(PageResponse.fromPage(tenants));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "获取平台工作空间列表", operationId = "listPlatformTenants")
    @GetMapping("/api/platform/tenants")
    @RequirePlatformAdmin
    @RequireLicenseFeature("multi_tenant_admin")
    public R<PageResponse<TenantResponse>> listPlatformTenants(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(tenantService.listPlatformTenantResponses(keyword)));
        }
        IPage<TenantResponse> tenants = tenantService.pagePlatformTenantResponses(
                pagination.toPage(),
                keyword
        );
        return R.ok(PageResponse.fromPage(tenants));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "开通平台工作空间", operationId = "createPlatformTenant")
    @PostMapping("/api/platform/tenants")
    @RequirePlatformAdmin
    @RequireLicenseFeature("multi_tenant_admin")
    public R<TenantResponse> createPlatformTenant(@Valid @RequestBody TenantRequest request) {
        User user = tenantAccessService.requireCurrentUser();
        Tenant tenant = tenantService.createTenant(request, user.getId());
        return R.ok(TenantResponse.from(tenant));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "更新平台工作空间", operationId = "updatePlatformTenant")
    @PutMapping("/api/platform/tenants/{id}")
    @RequirePlatformAdmin
    @RequireLicenseFeature("multi_tenant_admin")
    public R<TenantResponse> updatePlatformTenant(@PathVariable Long id, @Valid @RequestBody TenantRequest request) {
        return R.ok(TenantResponse.from(tenantService.updateTenant(id, request)));
    }

    @Tag(name = "Platform Tenant Management")
    @Operation(summary = "删除平台工作空间", operationId = "deletePlatformTenant")
    @DeleteMapping("/api/platform/tenants/{id}")
    @RequirePlatformAdmin
    @RequireLicenseFeature("multi_tenant_admin")
    public R<Void> deletePlatformTenant(@PathVariable Long id) {
        tenantService.deleteTenant(id);
        return R.ok();
    }
}
