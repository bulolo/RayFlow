package com.rayflow.server.controller;

import com.rayflow.server.service.FlinkUiProxyService;
import io.swagger.v3.oas.annotations.Hidden;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Hidden
@RequestMapping("/api/flink/jobs/{jobId}/ui")
@RequiredArgsConstructor
public class FlinkUiProxyController {

    private final FlinkUiProxyService proxyService;

    @GetMapping({"", "/", "/**"})
    public ResponseEntity<byte[]> proxy(@PathVariable Long jobId, HttpServletRequest request) {
        return proxyService.proxy(jobId, request);
    }
}
