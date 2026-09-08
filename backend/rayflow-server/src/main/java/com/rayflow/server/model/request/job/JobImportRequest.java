package com.rayflow.server.model.request.job;

import com.rayflow.server.model.response.job.JobExportDocument;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobImportRequest")
public class JobImportRequest {

    @Valid
    @NotNull(message = "导入文档不能为空")
    private JobExportDocument document;
}
