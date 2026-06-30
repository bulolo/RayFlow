package com.rayflow.server.controller;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.dto.TenantUserResponse;
import com.rayflow.server.model.dto.UserCreateRequest;
import com.rayflow.server.model.dto.UserUpdateRequest;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantUserService;
import com.rayflow.server.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * 用户管理
 */
@Tag(name = "User Management")
@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final TenantUserService tenantUserService;
    private final TenantAccessService tenantAccessService;

    @Operation(summary = "获取用户列表", operationId = "listUsers")
    @GetMapping
    public R<List<TenantUserResponse>> list() {
        return R.ok(tenantUserService.listUsers(tenantAccessService.requireCurrentTenantId()));
    }

    @Operation(summary = "创建用户", operationId = "createUser")
    @PostMapping
    public R<Void> create(@Valid @RequestBody UserCreateRequest request) {
        validateStatus(request.getStatus());
        tenantUserService.createUser(tenantAccessService.requireCurrentTenantId(), request);
        return R.ok();
    }

    @Operation(summary = "更新用户", operationId = "updateUser")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody UserUpdateRequest request) {
        validateStatus(request.getStatus());
        tenantUserService.updateUser(tenantAccessService.requireCurrentTenantId(), id, request);
        return R.ok();
    }

    @Operation(summary = "删除用户", operationId = "deleteUser")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        tenantUserService.deleteUser(tenantAccessService.requireCurrentTenantId(), id);
        return R.ok();
    }

    private static void validateStatus(Integer status) {
        if (status != null && status != 0 && status != 1) {
            throw new BusinessException(ResultCode.BAD_REQUEST);
        }
    }
}
