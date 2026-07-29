package com.rayflow.server.model.request.tenant;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * User update request.
 */
@Data
public class UserUpdateRequest {

    @Size(max = 64, message = "昵称不能超过 64 字符")
    private String nickname;

    @Email(message = "邮箱格式不合法")
    @Size(max = 128, message = "邮箱不能超过 128 字符")
    private String email;

    /** 工作空间角色: ADMIN / MEMBER */
    @Pattern(regexp = "ADMIN|MEMBER", message = "角色不合法")
    private String role;

    private Integer status;
}
