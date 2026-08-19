package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.platform.ObjectStorageBucketResponse;
import com.rayflow.server.model.response.platform.ObjectStorageContentResponse;
import com.rayflow.server.model.response.platform.ObjectStorageListResponse;
import com.rayflow.server.security.RequirePlatformAdmin;
import com.rayflow.server.service.PlatformObjectStorageService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.http.MediaType;

import java.util.List;

@Tag(name = "Platform Object Storage")
@RestController
@RequestMapping("/api/platform/object-storage")
@RequirePlatformAdmin
@RequiredArgsConstructor
public class PlatformObjectStorageController {

    private final PlatformObjectStorageService platformObjectStorageService;

    @Operation(summary = "获取平台对象存储 Bucket 列表", operationId = "listPlatformObjectStorageBuckets")
    @GetMapping("/buckets")
    public R<List<ObjectStorageBucketResponse>> listBuckets() {
        return R.ok(platformObjectStorageService.listBuckets());
    }

    @Operation(summary = "浏览平台对象存储文件", operationId = "listPlatformObjectStorageObjects")
    @GetMapping("/objects")
    public R<ObjectStorageListResponse> listObjects(
            @RequestParam(name = "bucket", required = false) String bucket,
            @RequestParam(name = "path", required = false) String path) {
        return R.ok(platformObjectStorageService.listObjects(bucket, path));
    }

    @Operation(summary = "上传或替换平台对象存储文件", operationId = "uploadPlatformObjectStorageObject")
    @PostMapping(value = "/objects:upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public R<Void> uploadObject(
            @RequestParam(name = "bucket", required = false) String bucket,
            @RequestParam(name = "path") String path,
            @RequestParam(name = "overwrite", required = false, defaultValue = "false") boolean overwrite,
            @RequestPart("file") MultipartFile file) {
        platformObjectStorageService.uploadObject(bucket, path, file, overwrite);
        return R.ok();
    }

    @Operation(summary = "预览平台对象存储文件内容", operationId = "previewPlatformObjectStorageObject")
    @GetMapping("/objects:preview")
    public R<ObjectStorageContentResponse> previewObject(
            @RequestParam(name = "bucket", required = false) String bucket,
            @RequestParam(name = "path") String path) {
        return R.ok(platformObjectStorageService.previewObject(bucket, path));
    }

    @Operation(summary = "下载平台对象存储文件", operationId = "downloadPlatformObjectStorageObject")
    @GetMapping("/objects:download")
    public ResponseEntity<InputStreamResource> downloadObject(
            @RequestParam(name = "bucket", required = false) String bucket,
            @RequestParam(name = "path") String path) {
        return platformObjectStorageService.downloadObject(bucket, path);
    }

    @Operation(summary = "删除平台对象存储文件", operationId = "deletePlatformObjectStorageObject")
    @DeleteMapping("/objects")
    public R<Void> deleteObject(
            @RequestParam(name = "bucket", required = false) String bucket,
            @RequestParam(name = "path") String path) {
        platformObjectStorageService.deleteObject(bucket, path);
        return R.ok();
    }
}
