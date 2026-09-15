package com.rayflow.server.model.request.flink;

import lombok.Data;

@Data
public class GatewayResourceRequest {
    private Double gatewayCpuRequest;
    private Double gatewayCpuLimit;
    private Integer gatewayMemoryRequestMiB;
    private Integer gatewayMemoryLimitMiB;
    private Integer gatewayHeapMiB;
}
