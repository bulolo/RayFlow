package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

@Data
public class FlinkMonitoringConfigRequest {
    @NotBlank @Size(max = 512)
    private String prometheusUrl;
    @NotBlank @Pattern(regexp = "NONE|BASIC|BEARER")
    private String authType = "NONE";
    @Size(max = 256)
    private String username;
    @Size(max = 2048)
    private String secret;
    @Size(max = 100)
    private List<@NotBlank @Size(max = 128) String> namespaces = List.of();
}
