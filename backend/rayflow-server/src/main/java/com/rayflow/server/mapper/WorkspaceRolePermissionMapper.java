package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.WorkspaceRolePermission;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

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
}
