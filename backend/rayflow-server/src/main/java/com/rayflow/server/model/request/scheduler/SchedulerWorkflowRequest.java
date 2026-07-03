package com.rayflow.server.model.request.scheduler;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class SchedulerWorkflowRequest {

    @NotBlank(message = "工作流名称不能为空")
    @Size(max = 256, message = "工作流名称不能超过 256 字符")
    private String workflowName;

    private String description;

    @Size(max = 128, message = "Cron 表达式不能超过 128 字符")
    private String cron;

    @Size(max = 128, message = "周期描述不能超过 128 字符")
    private String period;

    private String timezone = "Asia/Shanghai";

    @Pattern(regexp = "ACTIVE|PAUSED", message = "工作流状态不合法")
    private String status = "PAUSED";

    @Pattern(regexp = "TOPOLOGY|SERIAL_QUEUE", message = "执行模式不合法")
    private String executionMode = "TOPOLOGY";

    @Pattern(regexp = "BLOCK_ALL|CONTINUE_NEXT", message = "失败策略不合法")
    private String failureStrategy = "BLOCK_ALL";

    @Pattern(regexp = "SERIAL_RUNS|CONCURRENT", message = "并发策略不合法")
    private String concurrentPolicy = "SERIAL_RUNS";

    private Long alertChannelId;
}
