package com.rayflow.server.model.request.job;

import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobVersionRequest")
public class JobVersionRequest {
    private String remark;
}
