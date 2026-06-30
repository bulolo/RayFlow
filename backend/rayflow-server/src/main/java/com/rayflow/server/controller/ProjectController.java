package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.ProjectRequest;
import com.rayflow.server.model.entity.Project;
import com.rayflow.server.service.ProjectService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * 项目管理
 */
@Tag(name = "Project Management")
@RestController
@RequestMapping("/api/projects")
@RequiredArgsConstructor
public class ProjectController {

    private final ProjectService projectService;

    @Operation(summary = "获取项目列表", operationId = "listProjects")
    @GetMapping
    public R<List<Project>> list() {
        return R.ok(projectService.list());
    }

    @Operation(summary = "创建项目", operationId = "createProject")
    @PostMapping
    public R<Void> create(@Valid @RequestBody ProjectRequest request) {
        projectService.save(toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新项目", operationId = "updateProject")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody ProjectRequest request) {
        Project project = toEntity(request);
        project.setId(id);
        projectService.updateById(project);
        return R.ok();
    }

    @Operation(summary = "删除项目", operationId = "deleteProject")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        projectService.removeById(id);
        return R.ok();
    }

    private static Project toEntity(ProjectRequest request) {
        Project project = new Project();
        BeanUtils.copyProperties(request, project);
        return project;
    }
}
