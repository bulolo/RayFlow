package com.rayflow.server.model.request.tenant;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class TenantRequest {

    @NotBlank(message = "工作空间名称不能为空")
    @Size(max = 128, message = "工作空间名称不能超过 128 字符")
    private String tenantName;

    @NotBlank(message = "工作空间标识不能为空")
    @Pattern(regexp = "[a-z0-9][a-z0-9-]{1,62}", message = "工作空间标识仅支持小写字母、数字和中划线")
    private String tenantSlug;

    @Pattern(regexp = "ACTIVE|INACTIVE", message = "状态不合法")
    private String status = "ACTIVE";

    private Boolean locked;

    @Size(max = 512, message = "描述不能超过 512 字符")
    private String description;

    @Size(max = 128, message = "初始工作空间管理员用户名或邮箱不能超过 128 字符")
    private String adminUsername;

    @Size(max = 128, message = "初始工作空间管理员密码不能超过 128 字符")
    private String adminPassword;

    @Size(max = 64, message = "初始工作空间管理员昵称不能超过 64 字符")
    private String adminNickname;

    @Email(message = "初始工作空间管理员邮箱格式不合法")
    @Size(max = 128, message = "初始工作空间管理员邮箱不能超过 128 字符")
    private String adminEmail;
}
