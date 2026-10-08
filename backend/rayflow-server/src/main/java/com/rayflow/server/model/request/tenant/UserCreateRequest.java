package com.rayflow.server.model.request.tenant;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

/**
 * User create request.
 */
@Data
public class UserCreateRequest {

    @NotBlank(message = "账号不能为空")
    @Size(max = 64, message = "账号不能超过 64 字符")
    private String username;

    @Size(max = 128, message = "密码不能超过 128 字符")
    private String password;

    @Size(max = 64, message = "昵称不能超过 64 字符")
    private String nickname;

    @Email(message = "邮箱格式不合法")
    @Size(max = 128, message = "邮箱不能超过 128 字符")
    private String email;

    /** 工作空间角色: ADMIN / MEMBER */
    @Pattern(regexp = "ADMIN|MEMBER", message = "角色不合法")
    private String role = "MEMBER";

    private Integer status = 1;

    @Size(max = 20, message = "单个成员最多分配 20 个角色")
    private List<@jakarta.validation.constraints.NotNull Long> workspaceRoleIds;
}
