package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.mapper.UserMapper;
import com.rayflow.server.model.entity.User;
import org.springframework.util.StringUtils;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;

/**
 * 用户服务
 */
@Service
public class UserService extends ServiceImpl<UserMapper, User> {

    public User findByUsername(String username) {
        return this.getOne(Wrappers.<User>lambdaQuery()
                .eq(User::getUsername, username)
                .last("LIMIT 1"));
    }

    public User findByUsernameOrEmail(String identifier) {
        if (!StringUtils.hasText(identifier)) {
            return null;
        }
        String normalized = identifier.trim();
        return this.getOne(Wrappers.<User>lambdaQuery()
                .and(wrapper -> wrapper
                        .eq(User::getUsername, normalized)
                        .or()
                        .eq(User::getEmail, normalized))
                .last("LIMIT 1"));
    }

    public User findActiveByUsername(String username) {
        return this.getOne(Wrappers.<User>lambdaQuery()
                .eq(User::getUsername, username)
                .eq(User::getStatus, 1)
                .last("LIMIT 1"));
    }

    public User findActiveByUsernameOrEmail(String identifier) {
        if (!StringUtils.hasText(identifier)) {
            return null;
        }
        String normalized = identifier.trim();
        return this.getOne(Wrappers.<User>lambdaQuery()
                .and(wrapper -> wrapper
                        .eq(User::getUsername, normalized)
                        .or()
                        .eq(User::getEmail, normalized))
                .eq(User::getStatus, 1)
                .last("LIMIT 1"));
    }

    public void updateLastLoginAt(Long userId, LocalDateTime lastLoginAt) {
        lambdaUpdate()
                .eq(User::getId, userId)
                .set(User::getLastLoginAt, lastLoginAt)
                .update();
    }
}
