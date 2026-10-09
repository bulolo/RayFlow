package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.entity.DebeziumConnector;
import com.rayflow.server.model.request.resource.DebeziumConnectorRequest;
import com.rayflow.server.model.response.resource.DebeziumConnectorResponse;
import com.rayflow.server.model.response.resource.DebeziumRemoteConnectorResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.DebeziumConnectorService;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@Tag(name = "Debezium Connector Management")
@RestController
@RequestMapping("/api/debezium/connectors")
@RequiredArgsConstructor
@RequireWorkspacePermission("debezium")
public class DebeziumConnectorController {

    private final DebeziumConnectorService debeziumConnectorService;

    @Operation(summary = "获取 Debezium 连接器列表", operationId = "listDebeziumConnectors")
    @GetMapping
    public R<PageResponse<DebeziumConnectorResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(
                    debeziumConnectorService.listCurrentTenantConnectors(keyword),
                    DebeziumConnectorResponse::from));
        }
        IPage<DebeziumConnector> connectors = debeziumConnectorService.pageCurrentTenantConnectors(pagination.toPage(), keyword);
        return R.ok(PageResponse.fromPage(connectors, DebeziumConnectorResponse::from));
    }

    @Operation(summary = "获取 Debezium 连接器详情", operationId = "getDebeziumConnector")
    @GetMapping("/{id}")
    public R<DebeziumConnectorResponse> detail(@PathVariable Long id) {
        return R.ok(DebeziumConnectorResponse.from(debeziumConnectorService.getRequired(id)));
    }

    @Operation(summary = "创建 Debezium 连接器", operationId = "createDebeziumConnector")
    @PostMapping
    public R<Void> create(@Valid @RequestBody DebeziumConnectorRequest request) {
        debeziumConnectorService.createConnector(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Debezium 连接器", operationId = "updateDebeziumConnector")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody DebeziumConnectorRequest request) {
        debeziumConnectorService.updateConnector(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检测 Debezium 连接器", operationId = "checkDebeziumConnector")
    @PostMapping("/{id}:check")
    @RequireWorkspacePermission("debezium:test")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(debeziumConnectorService.checkConnector(id));
    }

    @Operation(summary = "获取 Debezium Connect 已有连接器任务", operationId = "listDebeziumRemoteConnectors")
    @GetMapping("/{id}/remote-connectors")
    public R<List<DebeziumRemoteConnectorResponse>> listRemoteConnectors(@PathVariable Long id) {
        return R.ok(debeziumConnectorService.listRemoteConnectors(id));
    }

    @Operation(summary = "暂停 Debezium Connect 远端连接器任务", operationId = "pauseDebeziumRemoteConnector")
    @PostMapping("/{id}/remote-connectors/{connectorName}:pause")
    @RequireWorkspacePermission("debezium:operate")
    public R<Boolean> pauseRemoteConnector(@PathVariable Long id, @PathVariable String connectorName) {
        return R.ok(debeziumConnectorService.pauseRemoteConnector(id, connectorName));
    }

    @Operation(summary = "恢复 Debezium Connect 远端连接器任务", operationId = "resumeDebeziumRemoteConnector")
    @PostMapping("/{id}/remote-connectors/{connectorName}:resume")
    @RequireWorkspacePermission("debezium:operate")
    public R<Boolean> resumeRemoteConnector(@PathVariable Long id, @PathVariable String connectorName) {
        return R.ok(debeziumConnectorService.resumeRemoteConnector(id, connectorName));
    }

    @Operation(summary = "重启 Debezium Connect 远端连接器任务", operationId = "restartDebeziumRemoteConnector")
    @PostMapping("/{id}/remote-connectors/{connectorName}:restart")
    @RequireWorkspacePermission("debezium:operate")
    public R<Boolean> restartRemoteConnector(@PathVariable Long id, @PathVariable String connectorName) {
        return R.ok(debeziumConnectorService.restartRemoteConnector(id, connectorName));
    }

    @Operation(summary = "卸载 Debezium Connect 远端连接器任务", operationId = "deleteDebeziumRemoteConnector")
    @DeleteMapping("/{id}/remote-connectors/{connectorName}")
    @RequireWorkspacePermission("debezium:operate")
    public R<Boolean> deleteRemoteConnector(@PathVariable Long id, @PathVariable String connectorName) {
        return R.ok(debeziumConnectorService.deleteRemoteConnector(id, connectorName));
    }

    @Operation(summary = "重启 Debezium Connect 远端连接器 Task", operationId = "restartDebeziumRemoteConnectorTask")
    @PostMapping("/{id}/remote-connectors/{connectorName}/tasks/{taskId}:restart")
    @RequireWorkspacePermission("debezium:operate")
    public R<Boolean> restartRemoteConnectorTask(@PathVariable Long id, @PathVariable String connectorName, @PathVariable Integer taskId) {
        return R.ok(debeziumConnectorService.restartRemoteConnectorTask(id, connectorName, taskId));
    }

    @Operation(summary = "删除 Debezium 连接器", operationId = "deleteDebeziumConnector")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        debeziumConnectorService.deleteConnector(id);
        return R.ok();
    }
}
