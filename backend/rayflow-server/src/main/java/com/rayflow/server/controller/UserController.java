package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.rayflow.common.result.R;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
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
    public R<Void> create(@RequestBody User user) {
        user.setPassword(passwordEncoder.encode(user.getPassword()));
        userService.save(user);
        return R.ok();
    }

    @Operation(summary = "更新用户", operationId = "updateUser")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @RequestBody User user) {
        user.setId(id);
        if (user.getPassword() != null && !user.getPassword().isBlank()) {
            user.setPassword(passwordEncoder.encode(user.getPassword()));
        } else {
            user.setPassword(null);
        }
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
}
