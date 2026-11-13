package com.rayflow.server.model.request.job;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import java.util.List;

@Data
public class JobSourceNamesRequest {
    @NotEmpty @Size(max = 100)
    private List<@NotBlank @Size(max = 256) String> jobNames;
    private Long clusterId;
    @io.swagger.v3.oas.annotations.media.Schema(description = "已存在作业的处理方式：SQL_ONLY 仅更新 SQL；OVERWRITE 覆盖作业定义；不传则新建副本")
    private ExistingJobStrategy existingJobStrategy;

    public enum ExistingJobStrategy { SQL_ONLY, OVERWRITE }
}
