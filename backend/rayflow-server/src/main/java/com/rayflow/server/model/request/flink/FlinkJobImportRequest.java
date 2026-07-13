package com.rayflow.server.model.request.flink;

import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class FlinkJobImportRequest {

    @Valid
    @NotNull(message = "导入文档不能为空")
    private FlinkJobExportDocument document;
}
