package com.rayflow.server.controller;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.dto.TenantUserResponse;
import com.rayflow.server.model.dto.UserCreateRequest;
import com.rayflow.server.model.dto.UserUpdateRequest;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantUserService;
import com.rayflow.server.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Locale;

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
    public R<PageResponse<TenantUserResponse>> list(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String keyword) {
        List<TenantUserResponse> users = tenantUserService.listUsers(tenantAccessService.requireCurrentTenantId());
        if (StringUtils.hasText(keyword)) {
            String normalized = keyword.trim().toLowerCase(Locale.ROOT);
            users = users.stream()
                    .filter(user -> contains(user.getUsername(), normalized)
                            || contains(user.getNickname(), normalized)
                            || contains(user.getEmail(), normalized)
                            || contains(user.getRole(), normalized))
                    .toList();
        }
        return R.ok(PageResponse.of(users, isPager, page, size));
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

    private static boolean contains(String value, String keyword) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(keyword);
    }
}
