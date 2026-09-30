package com.rayflow.server.model.request.scheduler;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class SchedulerResultAssertionRequest {

    @NotBlank
    @Pattern(regexp = "ROW_COUNT|COLUMN", message = "断言目标不合法")
    private String target = "ROW_COUNT";

    @Size(max = 128, message = "结果列名不能超过 128 字符")
    private String column;

    @NotBlank
    @Pattern(regexp = "EQ|NE|GT|GTE|LT|LTE|IS_NULL|IS_NOT_NULL", message = "比较方式不合法")
    private String operator = "EQ";

    @Size(max = 256, message = "期望值不能超过 256 字符")
    private String expectedValue;
}
