package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class FlinkMonitoringConfigResponse {
    private String prometheusUrl;
    private List<String> namespaces;
    private String authType;
    private String username;
    private boolean secretConfigured;
    private boolean configured;
}
