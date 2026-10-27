package com.rayflow.server.model.request;

import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class CancelReasonRequest {

    @Size(max = 500, message = "取消原因不能超过 500 个字符")
    private String reason;
}
