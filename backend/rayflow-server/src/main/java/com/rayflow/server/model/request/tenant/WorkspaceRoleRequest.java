package com.rayflow.server.model.request.tenant;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

@Data
public class WorkspaceRoleRequest {

    @NotBlank(message = "角色名称不能为空")
    @Size(max = 40, message = "角色名称不能超过 40 个字符")
    private String name;

    @Size(max = 200, message = "角色说明不能超过 200 个字符")
    private String description;

    @Size(max = 300, message = "权限项不能超过 300 个")
    private List<@NotBlank(message = "权限标识不能为空") @Size(max = 128, message = "权限标识不能超过 128 个字符") String> permissionKeys;
}
