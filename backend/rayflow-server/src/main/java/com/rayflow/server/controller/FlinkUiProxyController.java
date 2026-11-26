package com.rayflow.server.controller;

import com.rayflow.server.service.FlinkUiProxyService;
import io.swagger.v3.oas.annotations.Hidden;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import com.rayflow.server.security.RequireWorkspacePermission;

@RestController
@Hidden
@RequiredArgsConstructor
public class FlinkUiProxyController {

    private final FlinkUiProxyService proxyService;

    @GetMapping({"/api/flink/jobs/{jobId}/ui", "/api/flink/jobs/{jobId}/ui/", "/api/flink/jobs/{jobId}/ui/**"})
    @RequireWorkspacePermission(value = "job", resourceWorkspace = true)
    public ResponseEntity<byte[]> proxy(@PathVariable Long jobId, HttpServletRequest request) {
        return proxyService.proxy(jobId, request);
    }

    @GetMapping({"/api/flink/runtimes/{clusterId}/ui", "/api/flink/runtimes/{clusterId}/ui/", "/api/flink/runtimes/{clusterId}/ui/**"})
    @RequireWorkspacePermission(value = "flink-runtime:read", resourceWorkspace = true)
    public ResponseEntity<byte[]> proxyCluster(@PathVariable Long clusterId, HttpServletRequest request) {
        return proxyService.proxyCluster(clusterId, request);
    }
}
