package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.TenantUserRoleMapper;
import com.rayflow.server.mapper.WorkspaceRoleMapper;
import com.rayflow.server.model.entity.TenantUserRole;
import com.rayflow.server.model.entity.WorkspaceRole;
import com.rayflow.server.model.response.tenant.TenantUserResponse;
import com.rayflow.server.security.WorkspaceRoleDefaults;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class WorkspaceRoleAssignmentService {

    private final TenantUserRoleMapper assignmentMapper;
    private final WorkspaceRoleMapper roleMapper;
    private final WorkspaceRoleProvisioner roleProvisioner;

    @Transactional
    public void replaceAssignments(Long tenantId, Long userId, Collection<Long> requestedRoleIds) {
        List<Long> roleIds = requestedRoleIds == null
                ? List.of()
                : new ArrayList<>(new LinkedHashSet<>(requestedRoleIds));
        if (!roleIds.isEmpty()) {
            long validCount = roleMapper.selectCount(new LambdaQueryWrapper<WorkspaceRole>()
                    .eq(WorkspaceRole::getTenantId, tenantId)
                    .in(WorkspaceRole::getId, roleIds));
            if (validCount != roleIds.size()) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "所选角色不存在或不属于当前工作空间");
            }
        }
        WorkspaceRole adminRole = roleMapper.selectOne(new LambdaQueryWrapper<WorkspaceRole>()
                .eq(WorkspaceRole::getTenantId, tenantId)
                .eq(WorkspaceRole::getSystemKey, WorkspaceRoleDefaults.ADMIN));
        boolean currentlyAdmin = adminRole != null && assignmentMapper.selectCount(new LambdaQueryWrapper<TenantUserRole>()
                .eq(TenantUserRole::getTenantId, tenantId)
                .eq(TenantUserRole::getUserId, userId)
                .eq(TenantUserRole::getRoleId, adminRole.getId())) > 0;
        boolean remainsAdmin = adminRole != null && roleIds.contains(adminRole.getId());
        long adminCount = adminRole == null ? 0 : assignmentMapper.selectCount(new LambdaQueryWrapper<TenantUserRole>()
                .eq(TenantUserRole::getTenantId, tenantId)
                .eq(TenantUserRole::getRoleId, adminRole.getId()));
        if (currentlyAdmin && !remainsAdmin && adminCount <= 1) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作空间至少需要保留一名管理员");
        }
        assignmentMapper.delete(new LambdaQueryWrapper<TenantUserRole>()
                .eq(TenantUserRole::getTenantId, tenantId)
                .eq(TenantUserRole::getUserId, userId));
        for (Long roleId : roleIds) {
            TenantUserRole assignment = new TenantUserRole();
            assignment.setTenantId(tenantId);
            assignment.setUserId(userId);
            assignment.setRoleId(roleId);
            assignmentMapper.insert(assignment);
        }
    }

    @Transactional
    public void assignSystemRole(Long tenantId, Long userId, String systemKey) {
        WorkspaceRoleDefaults.Role defaults = WorkspaceRoleDefaults.roles().stream()
                .filter(item -> systemKey.equals(item.key()))
                .findFirst()
                .orElseThrow();
        WorkspaceRole role = roleProvisioner.ensureRole(tenantId, defaults);
        replaceAssignments(tenantId, userId, List.of(role.getId()));
    }

    public void requireNotLastAdministrator(Long tenantId, Long userId) {
        WorkspaceRole adminRole = roleMapper.selectOne(new LambdaQueryWrapper<WorkspaceRole>()
                .eq(WorkspaceRole::getTenantId, tenantId)
                .eq(WorkspaceRole::getSystemKey, WorkspaceRoleDefaults.ADMIN));
        if (adminRole == null) return;
        boolean isAdmin = assignmentMapper.selectCount(new LambdaQueryWrapper<TenantUserRole>()
                .eq(TenantUserRole::getTenantId, tenantId)
                .eq(TenantUserRole::getUserId, userId)
                .eq(TenantUserRole::getRoleId, adminRole.getId())) > 0;
        long adminCount = assignmentMapper.selectCount(new LambdaQueryWrapper<TenantUserRole>()
                .eq(TenantUserRole::getTenantId, tenantId)
                .eq(TenantUserRole::getRoleId, adminRole.getId()));
        if (isAdmin && adminCount <= 1) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作空间至少需要保留一名管理员");
        }
    }

    public Map<Long, List<TenantUserResponse.AssignedWorkspaceRole>> assignmentsByUser(
            Long tenantId, Collection<Long> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, List<Long>> roleIdsByUser = assignmentMapper.selectList(new LambdaQueryWrapper<TenantUserRole>()
                        .eq(TenantUserRole::getTenantId, tenantId)
                        .in(TenantUserRole::getUserId, userIds))
                .stream()
                .collect(Collectors.groupingBy(TenantUserRole::getUserId,
                        Collectors.mapping(TenantUserRole::getRoleId, Collectors.toList())));
        List<Long> allRoleIds = roleIdsByUser.values().stream().flatMap(Collection::stream).distinct().toList();
        if (allRoleIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, TenantUserResponse.AssignedWorkspaceRole> roles = roleMapper.selectList(
                        new LambdaQueryWrapper<WorkspaceRole>()
                                .eq(WorkspaceRole::getTenantId, tenantId)
                                .in(WorkspaceRole::getId, allRoleIds))
                .stream()
                .collect(Collectors.toMap(WorkspaceRole::getId, role -> TenantUserResponse.AssignedWorkspaceRole.builder()
                        .id(role.getId()).name(role.getRoleName()).systemKey(role.getSystemKey()).build()));
        return roleIdsByUser.entrySet().stream().collect(Collectors.toMap(Map.Entry::getKey,
                entry -> entry.getValue().stream().map(roles::get).filter(java.util.Objects::nonNull).toList()));
    }

}
