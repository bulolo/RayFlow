package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.entity.FlinkJobTemplate;
import com.rayflow.server.model.request.resource.FlinkJobTemplateRequest;
import com.rayflow.server.model.response.resource.FlinkJobTemplateResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlinkJobTemplateService;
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

@Tag(name = "Flink SQL Template Management")
@RestController
@RequestMapping("/api/flink/job-templates")
@RequiredArgsConstructor
public class FlinkJobTemplateController {

    private final FlinkJobTemplateService flinkJobTemplateService;

    @Operation(summary = "获取 Flink SQL 模板分类", operationId = "listFlinkJobTemplateCategories")
    @GetMapping("/categories")
    public R<List<String>> listCategories() {
        return R.ok(flinkJobTemplateService.listCategories());
    }

    @Operation(summary = "获取 Flink SQL 模板列表", operationId = "listFlinkJobTemplates")
    @GetMapping
    public R<PageResponse<FlinkJobTemplateResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "category", required = false) String category,
            @RequestParam(name = "activeOnly", required = false, defaultValue = "false") Boolean activeOnly,
            @RequestParam(name = "sort", defaultValue = "sortOrder") String sort,
            @RequestParam(name = "order", defaultValue = "asc") String order) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(
                    flinkJobTemplateService.listTemplates(keyword, category, activeOnly, sort, order),
                    FlinkJobTemplateResponse::from
            ));
        }
        IPage<FlinkJobTemplate> templates = flinkJobTemplateService.pageTemplates(
                pagination.toPage(), keyword, category, activeOnly, sort, order
        );
        return R.ok(PageResponse.fromPage(templates, FlinkJobTemplateResponse::from));
    }

    @Operation(summary = "获取 Flink SQL 模板详情", operationId = "getFlinkJobTemplate")
    @GetMapping("/{id}")
    public R<FlinkJobTemplateResponse> detail(@PathVariable Long id) {
        return R.ok(FlinkJobTemplateResponse.from(flinkJobTemplateService.getRequired(id)));
    }

    @Operation(summary = "创建 Flink SQL 模板", operationId = "createFlinkJobTemplate")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlinkJobTemplateRequest request) {
        flinkJobTemplateService.createTemplate(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Flink SQL 模板", operationId = "updateFlinkJobTemplate")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlinkJobTemplateRequest request) {
        flinkJobTemplateService.updateTemplate(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "删除 Flink SQL 模板", operationId = "deleteFlinkJobTemplate")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flinkJobTemplateService.deleteTemplate(id);
        return R.ok();
    }
}
