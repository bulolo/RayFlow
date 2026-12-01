package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.VariableRequest;
import com.rayflow.server.model.response.resource.VariableJobReferenceResponse;
import com.rayflow.server.model.response.resource.VariableResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.VariableService;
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

@Tag(name = "Variable Management")
@RestController
@RequestMapping("/api/variables")
@RequiredArgsConstructor
@RequireWorkspacePermission("variable")
public class VariableController {

    private final VariableService variableService;

    @Operation(summary = "获取当前工作空间变量列表", operationId = "listVariables")
    @GetMapping
    public R<PageResponse<VariableResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(variableService.listCurrentTenantVariables()));
        }
        IPage<VariableResponse> variables = variableService.pageCurrentTenantVariables(
                pagination.toPage()
        );
        return R.ok(PageResponse.fromPage(variables));
    }

    @Operation(summary = "查看引用变量的作业", operationId = "listVariableJobReferences")
    @GetMapping("/{id}/job-references")
    public R<List<VariableJobReferenceResponse>> references(@PathVariable Long id) {
        return R.ok(variableService.listJobReferences(id));
    }

    @Operation(summary = "创建变量", operationId = "createVariable")
    @PostMapping
    public R<VariableResponse> create(@Valid @RequestBody VariableRequest request) {
        return R.ok(variableService.createVariable(request));
    }

    @Operation(summary = "更新变量", operationId = "updateVariable")
    @PutMapping("/{id}")
    public R<VariableResponse> update(@PathVariable Long id, @Valid @RequestBody VariableRequest request) {
        return R.ok(variableService.updateVariable(id, request));
    }

    @Operation(summary = "删除变量", operationId = "deleteVariable")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        variableService.deleteVariable(id);
        return R.ok();
    }
}
