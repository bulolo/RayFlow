package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.SqlServerProcedureDeploymentJobRequest;
import com.rayflow.server.model.response.resource.SqlServerProcedureDeploymentJobResponse;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.service.SqlServerProcedureDeploymentJobService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@Tag(name = "SQL Server Procedure Deployment Jobs")
@RestController
@RequestMapping("/api/sqlserver/procedure-deployment-jobs")
@RequiredArgsConstructor
@RequireWorkspacePermission("data-source")
public class SqlServerProcedureDeploymentJobController {
    private final SqlServerProcedureDeploymentJobService service;

    @Operation(summary = "List SQL Server procedure deployment jobs", operationId = "listSqlServerProcedureDeploymentJobs")
    @GetMapping
    public R<List<SqlServerProcedureDeploymentJobResponse>> list(@RequestParam(required = false) String keyword) {
        return R.ok(service.list(keyword));
    }

    @Operation(summary = "Get SQL Server procedure deployment job", operationId = "getSqlServerProcedureDeploymentJob")
    @GetMapping("/{id}")
    public R<SqlServerProcedureDeploymentJobResponse> get(@PathVariable Long id) { return R.ok(service.get(id)); }

    @Operation(summary = "Create SQL Server procedure deployment job", operationId = "createSqlServerProcedureDeploymentJob")
    @PostMapping
    @RequireWorkspacePermission("data-source:create")
    public R<Void> create(@Valid @RequestBody SqlServerProcedureDeploymentJobRequest request) { service.create(request); return R.ok(); }

    @Operation(summary = "Update SQL Server procedure deployment job", operationId = "updateSqlServerProcedureDeploymentJob")
    @PutMapping("/{id}")
    @RequireWorkspacePermission("data-source:update")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody SqlServerProcedureDeploymentJobRequest request) { service.update(id, request); return R.ok(); }

    @Operation(summary = "Delete SQL Server procedure deployment job", operationId = "deleteSqlServerProcedureDeploymentJob")
    @DeleteMapping("/{id}")
    @RequireWorkspacePermission("data-source:delete")
    public R<Void> delete(@PathVariable Long id) { service.delete(id); return R.ok(); }

    @Operation(summary = "Deploy procedure to multiple SQL Server data sources", operationId = "deploySqlServerProcedureDeploymentJob")
    @PostMapping("/{id}:deploy")
    @RequireWorkspacePermission("data-source:update")
    public R<List<SqlServerProcedureDeploymentJobResponse.Deployment>> deploy(@PathVariable Long id,
            @Valid @RequestBody DeployRequest request) {
        return R.ok(service.deploy(id, request.getDataSourceIds()));
    }

    @Operation(summary = "Uninstall SQL Server procedure from data sources", operationId = "uninstallSqlServerProcedureDeploymentJob")
    @PostMapping("/{id}:uninstall")
    @RequireWorkspacePermission("data-source:update")
    public R<List<SqlServerProcedureDeploymentJobResponse.Deployment>> uninstall(@PathVariable Long id,
            @Valid @RequestBody DeployRequest request) {
        return R.ok(service.uninstall(id, request.getDataSourceIds()));
    }

    @Data
    public static class DeployRequest { private List<Long> dataSourceIds; }
}
