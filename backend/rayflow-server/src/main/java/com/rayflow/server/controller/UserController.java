package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.request.tenant.UserCreateRequest;
import com.rayflow.server.model.request.tenant.UserPasswordResetRequest;
import com.rayflow.server.model.request.tenant.UserUpdateRequest;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.response.tenant.TenantUserResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.security.RequireTenantAdmin;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantUserService;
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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 工作空间成员管理
 */
@Tag(name = "Workspace Member Management")
@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final TenantUserService tenantUserService;
    private final TenantAccessService tenantAccessService;

    @Operation(summary = "获取当前工作空间成员列表", operationId = "listUsers")
    @GetMapping
    public R<PageResponse<TenantUserResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(tenantUserService.listUsers(tenantId, keyword)));
        }
        IPage<TenantUserResponse> users = tenantUserService.pageUsers(
                tenantId,
                pagination.toPage(),
                keyword
        );
        return R.ok(PageResponse.fromPage(users));
    }

    @Operation(summary = "添加工作空间成员", operationId = "createUser")
    @PostMapping
    @RequireTenantAdmin
    public R<Void> create(@Valid @RequestBody UserCreateRequest request) {
        validateStatus(request.getStatus());
        User operator = tenantAccessService.requireCurrentUser();
        tenantUserService.createUser(tenantAccessService.requireCurrentTenantId(), operator, request);
        return R.ok();
    }

    @Operation(summary = "更新工作空间成员", operationId = "updateUser")
    @PutMapping("/{id}")
    @RequireTenantAdmin
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody UserUpdateRequest request) {
        validateStatus(request.getStatus());
        User operator = tenantAccessService.requireCurrentUser();
        tenantUserService.updateUser(tenantAccessService.requireCurrentTenantId(), operator, id, request);
        return R.ok();
    }

    @Operation(summary = "重置工作空间成员密码", operationId = "resetUserPassword")
    @PostMapping("/{id}/password")
    @RequireTenantAdmin
    public R<Void> resetPassword(@PathVariable Long id, @Valid @RequestBody UserPasswordResetRequest request) {
        User operator = tenantAccessService.requireCurrentUser();
        tenantUserService.resetPassword(tenantAccessService.requireCurrentTenantId(), operator, id, request.getPassword());
        return R.ok();
    }

    @Operation(summary = "移除工作空间成员", operationId = "deleteUser")
    @DeleteMapping("/{id}")
    @RequireTenantAdmin
    public R<Void> delete(@PathVariable Long id) {
        tenantUserService.deleteUser(tenantAccessService.requireCurrentTenantId(), id);
        return R.ok();
    }

    private static void validateStatus(Integer status) {
        if (status != null && status != 0 && status != 1) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "用户状态仅支持 0 或 1");
        }
    }
}
