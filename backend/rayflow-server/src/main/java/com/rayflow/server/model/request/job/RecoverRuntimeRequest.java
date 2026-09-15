package com.rayflow.server.model.request.job;

import jakarta.validation.constraints.Size;
import lombok.Data;

/** Optional physical Job ID used to recover a Kubernetes Session execution. */
@Data
public class RecoverRuntimeRequest {
    @Size(max = 128, message = "Flink Job ID 格式无效")
    private String flinkJobId;
}
