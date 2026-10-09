package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.WorkspaceRolePermission;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface WorkspaceRolePermissionMapper extends BaseMapper<WorkspaceRolePermission> {

    @Insert("""
            INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
            VALUES (#{tenantId}, #{roleId}, #{permissionKey})
            ON CONFLICT (tenant_id, role_id, permission_key) DO NOTHING
            """)
    int insertIfAbsent(
            @Param("tenantId") Long tenantId,
            @Param("roleId") Long roleId,
            @Param("permissionKey") String permissionKey);

    @Select("""
            SELECT DISTINCT permission.permission_key
            FROM rf_tenant_user_role assignment
            JOIN rf_workspace_role role
              ON role.tenant_id = assignment.tenant_id
             AND role.id = assignment.role_id
             AND role.deleted = 0
            JOIN rf_workspace_role_permission permission
              ON permission.tenant_id = role.tenant_id
             AND permission.role_id = role.id
            WHERE assignment.tenant_id = #{tenantId}
              AND assignment.user_id = #{userId}
            ORDER BY permission.permission_key
            """)
    java.util.List<String> selectEffectivePermissionKeys(
            @Param("tenantId") Long tenantId,
            @Param("userId") Long userId);

    @Select("""
            SELECT role.system_key
            FROM rf_tenant_user_role assignment
            JOIN rf_workspace_role role
              ON role.tenant_id = assignment.tenant_id
             AND role.id = assignment.role_id
             AND role.deleted = 0
            WHERE assignment.tenant_id = #{tenantId}
              AND assignment.user_id = #{userId}
              AND role.system_key IS NOT NULL
            """)
    java.util.List<String> selectAssignedSystemRoleKeys(
            @Param("tenantId") Long tenantId,
            @Param("userId") Long userId);
}
