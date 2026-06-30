package com.rayflow.server.model.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * Fluss catalog create/update request DTO.
 */
@Data
public class FlussCatalogRequest {

    @NotBlank(message = "Catalog 名称不能为空")
    @Size(max = 128, message = "Catalog 名称不能超过 128 字符")
    private String catalogName;

    @NotBlank(message = "Bootstrap servers 不能为空")
    @Size(max = 512, message = "Bootstrap servers 不能超过 512 字符")
    private String bootstrapServers;

    @Size(max = 128, message = "默认数据库名称不能超过 128 字符")
    private String defaultDatabase = "default";

    @Pattern(regexp = "ACTIVE|INACTIVE", message = "Catalog 状态不合法")
    private String status = "ACTIVE";

    private String description;
}
