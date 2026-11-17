package com.rayflow.server.model.request.scheduler;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

@Data
public class SchedulerSqlValidationPrepareRequest {

    @NotEmpty(message = "请选择需要校验的作业")
    @Size(max = 200, message = "单次最多预检 200 个作业")
    private List<Long> jobIds;
}
