package com.rayflow.server.model.request.system;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class PlatformSettingsRequest {

    @NotBlank(message = "平台名称不能为空")
    @Size(max = 128, message = "平台名称不能超过 128 字符")
    private String platformName;

    @NotBlank(message = "平台副标题不能为空")
    @Size(max = 256, message = "平台副标题不能超过 256 字符")
    private String platformTagline;

    @Size(max = 1024, message = "Logo URL 不能超过 1024 字符")
    private String logoUrl;

    private Boolean hideOpenSourceInfo;

    @Size(max = 512, message = "BuildKit 镜像不能超过 512 字符")
    private String buildkitImage;
}
