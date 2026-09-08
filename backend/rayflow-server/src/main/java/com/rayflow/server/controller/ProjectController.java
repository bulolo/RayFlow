package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.project.ProjectRequest;
import com.rayflow.server.model.response.project.ProjectResponse;
import com.rayflow.server.service.ProjectService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/projects")
@RequiredArgsConstructor
@Tag(name = "Project Management")
public class ProjectController {
    private final ProjectService projectService;

    @GetMapping
    @Operation(summary = "获取当前工作空间项目", operationId = "listProjects")
    public R<List<ProjectResponse>> list() {
        return R.ok(projectService.listCurrentProjects());
    }

    @PostMapping
    @Operation(summary = "创建项目", operationId = "createProject")
    public R<ProjectResponse> create(@Valid @RequestBody ProjectRequest request) {
        return R.ok(projectService.create(request));
    }

    @PutMapping("/{id}")
    @Operation(summary = "更新项目", operationId = "updateProject")
    public R<ProjectResponse> update(@PathVariable Long id, @Valid @RequestBody ProjectRequest request) {
        return R.ok(projectService.update(id, request));
    }

    @PostMapping("/{id}:archive")
    @Operation(summary = "归档项目", operationId = "archiveProject")
    public R<ProjectResponse> archive(@PathVariable Long id) {
        return R.ok(projectService.archive(id));
    }
}
