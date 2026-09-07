package com.rayflow.server.model.request.flink;

import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobVersionRequest")
public class FlinkJobVersionRequest {
    private String remark;
}
