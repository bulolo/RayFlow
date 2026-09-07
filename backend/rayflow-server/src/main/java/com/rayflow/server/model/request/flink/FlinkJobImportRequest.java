package com.rayflow.server.model.request.flink;

import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobImportRequest")
public class FlinkJobImportRequest {

    @Valid
    @NotNull(message = "导入文档不能为空")
    private FlinkJobExportDocument document;
}
