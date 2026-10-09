package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.ServerConnectionRequest;
import com.rayflow.server.model.response.resource.ServerConnectionResponse;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.ServerConnectionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Server Connection Management")
@RestController
@RequestMapping("/api/server-connections")
@RequiredArgsConstructor
@RequireWorkspacePermission("server")
public class ServerConnectionController {
    private final ServerConnectionService serverConnectionService;

    @Operation(summary = "获取服务器连接列表", operationId = "listServerConnections")
    @GetMapping
    public R<PageResponse<ServerConnectionResponse>> list() {
        return R.ok(PageResponse.fromList(serverConnectionService.listCurrentTenantConnections(), ServerConnectionResponse::from));
    }

    @Operation(summary = "创建服务器连接", operationId = "createServerConnection")
    @PostMapping
    public R<Void> create(@Valid @RequestBody ServerConnectionRequest request) {
        serverConnectionService.createConnection(request);
        return R.ok();
    }

    @Operation(summary = "更新服务器连接", operationId = "updateServerConnection")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody ServerConnectionRequest request) {
        serverConnectionService.updateConnection(id, request);
        return R.ok();
    }

    @Operation(summary = "检查服务器 SSH 连接", operationId = "checkServerConnection")
    @PostMapping("/{id}:check")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(serverConnectionService.checkConnection(id));
    }

    @Operation(summary = "删除服务器连接", operationId = "deleteServerConnection")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        serverConnectionService.deleteConnection(id);
        return R.ok();
    }
}
