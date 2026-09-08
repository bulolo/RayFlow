package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.User;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface UserMapper extends BaseMapper<User> {
    /** Include deleted accounts: startup must not recreate explicitly removed users. */
    @Select("SELECT EXISTS (SELECT 1 FROM rf_user WHERE username = #{username})")
    boolean existsBootstrapUsername(@Param("username") String username);
}
