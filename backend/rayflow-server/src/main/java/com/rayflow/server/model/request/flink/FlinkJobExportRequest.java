package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobExportRequest")
public class FlinkJobExportRequest {

    @NotEmpty(message = "请选择要导出的作业")
    @Size(max = 100, message = "单次最多导出 100 个作业")
    private List<@NotNull(message = "作业 ID 不能为空") Long> ids;
}
