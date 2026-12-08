package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.platform.ObjectStorageContentResponse;
import com.rayflow.server.model.response.platform.ObjectStorageListResponse;
import com.rayflow.server.service.ResourceObjectStorageService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Resource Object Storage")
@RestController
@RequestMapping("/api/resources/object-storage")
@RequiredArgsConstructor
@RequireWorkspacePermission("object-storage")
public class ResourceObjectStorageController {

    private final ResourceObjectStorageService resourceObjectStorageService;

    @Operation(summary = "浏览当前工作空间对象存储文件", operationId = "listWorkspaceObjectStorageObjects")
    @GetMapping("/objects")
    public R<ObjectStorageListResponse> listObjects(@RequestParam(name = "path", required = false) String path) {
        return R.ok(resourceObjectStorageService.listObjects(path));
    }

    @Operation(summary = "预览当前工作空间对象存储文件内容", operationId = "previewWorkspaceObjectStorageObject")
    @GetMapping("/objects/preview")
    @RequireWorkspacePermission("object-storage:read")
    public R<ObjectStorageContentResponse> previewObject(@RequestParam(name = "path") String path) {
        return R.ok(resourceObjectStorageService.previewObject(path));
    }

    @Operation(summary = "下载当前工作空间对象存储文件", operationId = "downloadWorkspaceObjectStorageObject")
    @GetMapping("/objects/download")
    @RequireWorkspacePermission("object-storage:read")
    public ResponseEntity<InputStreamResource> downloadObject(@RequestParam(name = "path") String path) {
        return resourceObjectStorageService.downloadObject(path);
    }
}
