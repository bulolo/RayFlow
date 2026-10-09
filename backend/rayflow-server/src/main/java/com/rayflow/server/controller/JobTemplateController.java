package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.entity.JobTemplate;
import com.rayflow.server.model.request.resource.JobTemplateRequest;
import com.rayflow.server.model.response.resource.JobTemplateResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.JobTemplateService;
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
@RequireWorkspacePermission("flink-job")
public class JobTemplateController {

    private final JobTemplateService jobTemplateService;

    @Operation(summary = "获取 作业模板分类", operationId = "listFlinkJobTemplateCategories")
    @GetMapping("/categories")
    public R<List<String>> listCategories(@RequestParam(name = "jobType", defaultValue = "SQL") String jobType) {
        return R.ok(jobTemplateService.listCategories(jobType));
    }

    @Operation(summary = "获取 作业模板列表", operationId = "listFlinkJobTemplates")
    @GetMapping
    public R<PageResponse<JobTemplateResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "category", required = false) String category,
            @RequestParam(name = "activeOnly", required = false, defaultValue = "false") Boolean activeOnly,
            @RequestParam(name = "sort", defaultValue = "sortOrder") String sort,
            @RequestParam(name = "order", defaultValue = "asc") String order,
            @RequestParam(name = "jobType", defaultValue = "SQL") String jobType) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(
                    jobTemplateService.listTemplates(keyword, category, activeOnly, sort, order, jobType),
                    JobTemplateResponse::from
            ));
        }
        IPage<JobTemplate> templates = jobTemplateService.pageTemplates(
                pagination.toPage(), keyword, category, activeOnly, sort, order, jobType
        );
        return R.ok(PageResponse.fromPage(templates, JobTemplateResponse::from));
    }

    @Operation(summary = "获取 作业模板详情", operationId = "getFlinkJobTemplate")
    @GetMapping("/{id}")
    public R<JobTemplateResponse> detail(@PathVariable Long id) {
        return R.ok(JobTemplateResponse.from(jobTemplateService.getRequired(id)));
    }

    @Operation(summary = "创建 作业模板", operationId = "createFlinkJobTemplate")
    @PostMapping
    public R<Void> create(@Valid @RequestBody JobTemplateRequest request) {
        jobTemplateService.createTemplate(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 作业模板", operationId = "updateFlinkJobTemplate")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody JobTemplateRequest request) {
        jobTemplateService.updateTemplate(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "删除 作业模板", operationId = "deleteFlinkJobTemplate")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        jobTemplateService.deleteTemplate(id);
        return R.ok();
    }
}
