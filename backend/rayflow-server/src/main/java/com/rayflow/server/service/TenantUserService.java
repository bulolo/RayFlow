package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.TenantUserMapper;
import com.rayflow.server.mapper.TenantUserRoleMapper;
import com.rayflow.server.model.entity.TenantUserRole;
import com.rayflow.server.model.request.tenant.UserCreateRequest;
import com.rayflow.server.model.request.tenant.UserUpdateRequest;
import com.rayflow.server.model.response.tenant.TenantUserResponse;
import com.rayflow.server.model.entity.TenantUser;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PlatformRole;
import com.rayflow.server.model.enums.TenantRole;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class TenantUserService extends ServiceImpl<TenantUserMapper, TenantUser> {
    private final UserService userService;
    private final PasswordEncoder passwordEncoder;
    private final WorkspaceRoleAssignmentService roleAssignmentService;
    private final TenantUserRoleMapper tenantUserRoleMapper;

    public List<TenantUserResponse> listUsers(Long tenantId, String keyword) {
        List<TenantUserResponse> users = baseMapper.listUsersByTenantId(tenantId, normalizeKeyword(keyword));
        attachWorkspaceRoles(tenantId, users);
        return users;
    }

    public IPage<TenantUserResponse> pageUsers(Long tenantId, Page<TenantUserResponse> page, String keyword) {
        IPage<TenantUserResponse> result = baseMapper.pageUsersByTenantId(page, tenantId, normalizeKeyword(keyword));
        attachWorkspaceRoles(tenantId, result.getRecords());
        return result;
    }

    public TenantUser getRequiredMembership(Long tenantId, Long userId) {
        TenantUser tenantUser = lambdaQuery()
                .eq(TenantUser::getTenantId, tenantId)
                .eq(TenantUser::getUserId, userId)
                .last("LIMIT 1")
                .one();
        if (tenantUser == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "租户成员不存在");
        }
        return tenantUser;
    }

    @Transactional
    public void createUser(Long tenantId, User operator, UserCreateRequest request) {
        User user = resolveUserForCreate(request);
        if (user == null) {
            user = new User();
            user.setUsername(request.getUsername().trim());
            user.setPassword(passwordEncoder.encode(validateNewUserPassword(request.getPassword())));
            user.setNickname(request.getNickname());
            user.setEmail(request.getEmail());
            user.setRole(PlatformRole.USER);
            user.setStatus(request.getStatus() == null ? 1 : request.getStatus());
            userService.save(user);
        } else {
            rejectCrossTenantExistingUserAttach(tenantId, operator, user);
        }

        boolean exists = lambdaQuery()
                .eq(TenantUser::getTenantId, tenantId)
                .eq(TenantUser::getUserId, user.getId())
                .exists();
        if (exists) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前用户已在该租户中");
        }

        TenantUser membership = new TenantUser();
        membership.setTenantId(tenantId);
        membership.setUserId(user.getId());
        membership.setTenantRole(normalizeRole(request.getRole()));
        save(membership);
        if (request.getWorkspaceRoleIds() == null) {
            String defaultWorkspaceRole = TenantRole.ADMIN.equalsIgnoreCase(membership.getTenantRole())
                    ? com.rayflow.server.security.WorkspaceRoleDefaults.ADMIN
                    : com.rayflow.server.security.WorkspaceRoleDefaults.READ_ONLY;
            roleAssignmentService.assignSystemRole(tenantId, user.getId(), defaultWorkspaceRole);
        } else {
            roleAssignmentService.replaceAssignments(tenantId, user.getId(), request.getWorkspaceRoleIds());
        }
    }

    private void rejectCrossTenantExistingUserAttach(Long tenantId, User operator, User user) {
        if (isPlatformSuperAdmin(operator)) {
            return;
        }
        boolean belongsToCurrentTenant = lambdaQuery()
                .eq(TenantUser::getTenantId, tenantId)
                .eq(TenantUser::getUserId, user.getId())
                .exists();
        if (shouldRejectCrossTenantExistingUserAttach(operator, belongsToCurrentTenant)) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "已有账号不属于当前租户，请联系平台管理员添加");
        }
    }

    @Transactional
    public void updateUser(Long tenantId, User operator, Long userId, UserUpdateRequest request) {
        getRequiredMembership(tenantId, userId);
        User user = userService.getById(userId);
        if (user == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        rejectPlatformSuperAdminMutation(user);
        boolean globalAccountChanged = hasGlobalAccountChange(user, request);
        rejectCrossTenantGlobalAccountMutation(tenantId, operator, user, globalAccountChanged);
        if (globalAccountChanged) {
            if (request.getNickname() != null) {
                user.setNickname(request.getNickname());
            }
            if (request.getEmail() != null) {
                user.setEmail(request.getEmail());
            }
            if (request.getStatus() != null) {
                user.setStatus(request.getStatus());
            }
            userService.updateById(user);
        }

        if (request.getRole() != null && !request.getRole().isBlank()) {
            if (request.getWorkspaceRoleIds() == null) {
                String systemRole = TenantRole.ADMIN.equalsIgnoreCase(normalizeRole(request.getRole()))
                        ? com.rayflow.server.security.WorkspaceRoleDefaults.ADMIN
                        : com.rayflow.server.security.WorkspaceRoleDefaults.READ_ONLY;
                roleAssignmentService.assignSystemRole(tenantId, userId, systemRole);
            }
        }
        if (request.getWorkspaceRoleIds() != null) {
            roleAssignmentService.replaceAssignments(tenantId, userId, request.getWorkspaceRoleIds());
        }
    }

    @Transactional
    public void resetPassword(Long tenantId, User operator, Long userId, String password) {
        getRequiredMembership(tenantId, userId);
        User user = userService.getById(userId);
        if (user == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        rejectPlatformSuperAdminMutation(user);
        rejectCrossTenantGlobalAccountMutation(tenantId, operator, user, true);
        user.setPassword(passwordEncoder.encode(password));
        userService.updateById(user);
    }

    @Transactional
    public void deleteUser(Long tenantId, Long userId) {
        getRequiredMembership(tenantId, userId);
        User user = userService.getById(userId);
        if (user == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        rejectPlatformSuperAdminMutation(user);
        tenantUserRoleMapper.delete(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<TenantUserRole>()
                .eq(TenantUserRole::getTenantId, tenantId)
                .eq(TenantUserRole::getUserId, userId));
        lambdaUpdate()
                .eq(TenantUser::getTenantId, tenantId)
                .eq(TenantUser::getUserId, userId)
                .remove();
    }

    private void attachWorkspaceRoles(Long tenantId, List<TenantUserResponse> users) {
        if (users.isEmpty()) {
            return;
        }
        var rolesByUser = roleAssignmentService.assignmentsByUser(
                tenantId, users.stream().map(TenantUserResponse::getId).toList());
        users.forEach(user -> user.setWorkspaceRoles(rolesByUser.getOrDefault(user.getId(), List.of())));
    }

    private static void rejectPlatformSuperAdminMutation(User user) {
        if (user != null && PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "平台超级管理员不在工作空间成员管理范围内");
        }
    }

    private static boolean isPlatformSuperAdmin(User user) {
        return user != null && PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole());
    }

    static boolean shouldRejectCrossTenantExistingUserAttach(User operator, boolean belongsToCurrentTenant) {
        return !belongsToCurrentTenant && !isPlatformSuperAdmin(operator);
    }

    private void rejectCrossTenantGlobalAccountMutation(
            Long tenantId,
            User operator,
            User targetUser,
            boolean globalAccountChanged) {
        boolean belongsToOtherTenant = lambdaQuery()
                .eq(TenantUser::getUserId, targetUser.getId())
                .ne(TenantUser::getTenantId, tenantId)
                .exists();
        if (shouldRejectCrossTenantGlobalAccountMutation(operator, belongsToOtherTenant, globalAccountChanged)) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "该账号已加入其他租户，账号资料、状态和密码只能由平台管理员修改");
        }
    }

    static boolean shouldRejectCrossTenantGlobalAccountMutation(
            User operator,
            boolean belongsToOtherTenant,
            boolean globalAccountChanged) {
        return globalAccountChanged && belongsToOtherTenant && !isPlatformSuperAdmin(operator);
    }

    static boolean hasGlobalAccountChange(User user, UserUpdateRequest request) {
        return (request.getNickname() != null && !Objects.equals(user.getNickname(), request.getNickname()))
                || (request.getEmail() != null && !Objects.equals(user.getEmail(), request.getEmail()))
                || (request.getStatus() != null && !Objects.equals(user.getStatus(), request.getStatus()));
    }

    static String validateNewUserPassword(String password) {
        if (password == null || password.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "创建新用户时密码不能为空");
        }
        if (password.length() < 8) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "创建新用户时密码至少 8 位");
        }
        return password;
    }

    private User resolveUserForCreate(UserCreateRequest request) {
        String identifier = request.getUsername();
        if (request.getPassword() == null || request.getPassword().isBlank()) {
            return userService.findByUsernameOrEmail(identifier);
        }
        return userService.findByUsername(identifier);
    }

    private static String normalizeRole(String role) {
        return role == null || role.isBlank() ? TenantRole.MEMBER : role.trim().toUpperCase();
    }

    private static String normalizeKeyword(String keyword) {
        if (keyword == null || keyword.isBlank()) {
            return null;
        }
        return keyword.trim();
    }
}
