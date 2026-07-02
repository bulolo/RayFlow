package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.dto.TenantUserResponse;
import com.rayflow.server.model.entity.TenantUser;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface TenantUserMapper extends BaseMapper<TenantUser> {

    @Select("""
            SELECT
              u.id,
              tu.tenant_id AS tenantId,
              u.username,
              u.nickname,
              u.email,
              tu.tenant_role AS role,
              u.status,
              u.last_login_at AS lastLoginAt,
              u.created_at AS createdAt,
              u.updated_at AS updatedAt
            FROM rf_tenant_user tu
            JOIN rf_user u ON u.id = tu.user_id AND u.deleted = 0
            WHERE tu.deleted = 0 AND tu.tenant_id = #{tenantId} AND UPPER(u.role) <> 'SUPER_ADMIN'
            ORDER BY u.created_at DESC, u.id DESC
            """)
    List<TenantUserResponse> listUsersByTenantId(@Param("tenantId") Long tenantId);
}
