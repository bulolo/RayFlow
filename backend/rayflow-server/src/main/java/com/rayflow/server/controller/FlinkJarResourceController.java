package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.request.resource.FlinkJarResourceRequest;
import com.rayflow.server.model.response.resource.FlinkJarResourceResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlinkJarResourceService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@Tag(name = "Flink Jar Resource Management")
@RestController
@RequestMapping("/api/flink")
@RequiredArgsConstructor
@RequireWorkspacePermission("jar-resource")
public class FlinkJarResourceController {

    private final FlinkJarResourceService flinkJarResourceService;

    @Operation(summary = "获取 Flink JAR 资源列表", operationId = "listFlinkJarResources")
    @GetMapping("/jar-resources")
    public R<PageResponse<FlinkJarResourceResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "resourceScope", required = false) String resourceScope,
            @RequestParam(name = "compatibleFlinkVersion", required = false) String compatibleFlinkVersion,
            @RequestParam(name = "purpose", required = false) String purpose,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(flinkJarResourceService.listCurrentTenantResources(), FlinkJarResourceResponse::from));
        }
        IPage<FlinkJarResource> resources = flinkJarResourceService.pageCurrentTenantResources(
                pagination.toPage(), keyword, resourceScope, compatibleFlinkVersion, purpose, status
        );
        return R.ok(PageResponse.fromPage(resources, FlinkJarResourceResponse::from));
    }

    @Operation(summary = "获取 Flink JAR 资源详情", operationId = "getFlinkJarResource")
    @GetMapping("/jar-resources/{id}")
    public R<FlinkJarResourceResponse> detail(@PathVariable Long id) {
        return R.ok(FlinkJarResourceResponse.from(flinkJarResourceService.getRequired(id)));
    }

    @Operation(summary = "创建 Flink JAR 资源", operationId = "createFlinkJarResource")
    @PostMapping("/jar-resources")
    public R<Void> create(@Valid @RequestBody FlinkJarResourceRequest request) {
        flinkJarResourceService.createResource(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "上传 Flink JAR 资源", operationId = "uploadFlinkJarResource")
    @PostMapping(value = "/jar-resources:upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public R<FlinkJarResourceResponse> upload(
            @RequestPart("file") MultipartFile file,
            @RequestParam(name = "resourceName", required = false) String resourceName,
            @RequestParam(name = "resourceVersion", required = false) String resourceVersion,
            @RequestParam(name = "compatibleFlinkVersion", required = false, defaultValue = "2.x") String compatibleFlinkVersion,
            @RequestParam(name = "status", required = false, defaultValue = "ACTIVE") String status,
            @RequestParam(name = "purpose", required = false) String purpose,
            @RequestParam(name = "loadTarget", required = false, defaultValue = "USER_LIB") String loadTarget,
            @RequestParam(name = "pluginDirectory", required = false) String pluginDirectory) {
        FlinkJarResource resource = new FlinkJarResource();
        resource.setResourceName(resourceName);
        resource.setResourceVersion(resourceVersion);
        resource.setCompatibleFlinkVersion(compatibleFlinkVersion);
        resource.setStatus(status);
        resource.setPurpose(purpose);
        resource.setLoadTarget(loadTarget);
        resource.setPluginDirectory(pluginDirectory);
        return R.ok(FlinkJarResourceResponse.from(flinkJarResourceService.uploadResource(file, resource)));
    }

    @Operation(summary = "更新 Flink JAR 资源", operationId = "updateFlinkJarResource")
    @PutMapping("/jar-resources/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlinkJarResourceRequest request) {
        flinkJarResourceService.updateResource(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "删除 Flink JAR 资源", operationId = "deleteFlinkJarResource")
    @DeleteMapping("/jar-resources/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flinkJarResourceService.deleteResource(id);
        return R.ok();
    }

}
