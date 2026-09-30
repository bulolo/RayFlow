package com.rayflow.server.model.request.scheduler;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.validation.Valid;
import java.util.List;
import lombok.Data;

import static com.rayflow.server.model.enums.SchedulerConstants.TIMEOUT_POLICY_ALARM_ONLY;
import static com.rayflow.server.model.enums.SchedulerConstants.TIMEOUT_POLICY_PATTERN;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_EXECUTION_ENABLED_DEFAULT;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_FLINK;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_PATTERN;

@Data
public class SchedulerNodeRequest {

    @NotBlank(message = "节点标识不能为空")
    @Size(max = 64, message = "节点标识不能超过 64 字符")
    private String nodeKey;

    @Pattern(regexp = NODE_TYPE_PATTERN, message = "节点类型不合法")
    private String nodeType = NODE_TYPE_FLINK;

    private Long jobId;

    private Long starRocksConnectionId;

    @Size(max = 20000, message = "SQL 不能超过 20000 字符")
    private String sql;

    @Pattern(regexp = "QUERY|CHECK|COMMAND", message = "SQL 执行方式不合法")
    private String executionMode = "CHECK";

    @Valid
    @Size(max = 20, message = "最多配置 20 条结果断言")
    private List<SchedulerResultAssertionRequest> resultAssertions;

    @Pattern(regexp = "AND|OR", message = "断言组合方式不合法")
    private String assertionLogic = "AND";

    @Min(value = 0, message = "最大重试次数不能小于 0")
    private Integer maxRetries = 0;

    @Min(value = 1, message = "重试间隔不能小于 1 秒")
    private Integer retryInterval = 60;

    @Min(value = 0, message = "超时时间不能小于 0")
    private Integer timeoutMinutes = 0;

    @Pattern(regexp = TIMEOUT_POLICY_PATTERN, message = "超时策略不合法")
    private String onTimeout = TIMEOUT_POLICY_ALARM_ONLY;

    private Boolean executionEnabled = NODE_EXECUTION_ENABLED_DEFAULT;

    @Min(value = 0, message = "节点 X 坐标不能小于 0")
    private Integer positionX = 40;

    @Min(value = 0, message = "节点 Y 坐标不能小于 0")
    private Integer positionY = 80;
}
