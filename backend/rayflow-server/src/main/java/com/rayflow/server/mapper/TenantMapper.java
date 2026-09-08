package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.Tenant;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface TenantMapper extends BaseMapper<Tenant> {
    /** Include deleted workspaces so startup never restores a removed default workspace. */
    @Select("SELECT EXISTS (SELECT 1 FROM rf_tenant WHERE tenant_slug = 'default')")
    boolean existsBootstrapDefaultTenant();
}
