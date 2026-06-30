package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.dto.UserCreateRequest;
import com.rayflow.server.model.dto.UserUpdateRequest;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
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

    private final UserService userService;
    private final PasswordEncoder passwordEncoder;

    @Operation(summary = "获取用户列表", operationId = "listUsers")
    @GetMapping
    public R<List<User>> list() {
        List<User> users = userService.list();
        users.forEach(user -> user.setPassword(null));
        return R.ok(users);
    }

    @Operation(summary = "创建用户", operationId = "createUser")
    @PostMapping
    public R<Void> create(@Valid @RequestBody UserCreateRequest request) {
        validateStatus(request.getStatus());
        User user = new User();
        user.setUsername(request.getUsername());
        user.setPassword(passwordEncoder.encode(request.getPassword()));
        user.setNickname(request.getNickname());
        user.setEmail(request.getEmail());
        user.setRole(request.getRole() == null ? "USER" : request.getRole());
        user.setStatus(request.getStatus() == null ? 1 : request.getStatus());
        userService.save(user);
        return R.ok();
    }

    @Operation(summary = "更新用户", operationId = "updateUser")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody UserUpdateRequest request) {
        validateStatus(request.getStatus());
        User user = new User();
        user.setId(id);
        if (request.getPassword() != null && !request.getPassword().isBlank()) {
            user.setPassword(passwordEncoder.encode(request.getPassword()));
        }
        user.setNickname(request.getNickname());
        user.setEmail(request.getEmail());
        user.setRole(request.getRole());
        user.setStatus(request.getStatus());
        userService.update(
                user,
                Wrappers.<User>lambdaUpdate().eq(User::getId, id)
        );
        return R.ok();
    }

    @Operation(summary = "删除用户", operationId = "deleteUser")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        userService.removeById(id);
        return R.ok();
    }

    private static void validateStatus(Integer status) {
        if (status != null && status != 0 && status != 1) {
            throw new BusinessException(ResultCode.BAD_REQUEST);
        }
    }
}
