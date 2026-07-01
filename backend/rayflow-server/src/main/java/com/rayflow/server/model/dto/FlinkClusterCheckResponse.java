package com.rayflow.server.model.dto;

import lombok.AllArgsConstructor;
import lombok.Data;

@Data
@AllArgsConstructor
public class FlinkClusterCheckResponse {

    private boolean clusterReachable;

    private String clusterStatus;

    private String gatewayStatus;

    private String flinkVersion;
}
