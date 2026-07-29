package com.rayflow.server.model.request.tenant;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 工作空间成员重置密码请求。
 */
@Data
public class UserPasswordResetRequest {

    @NotBlank(message = "新密码不能为空")
    @Size(min = 8, max = 128, message = "密码长度必须在 8 到 128 字符之间")
    private String password;
}
