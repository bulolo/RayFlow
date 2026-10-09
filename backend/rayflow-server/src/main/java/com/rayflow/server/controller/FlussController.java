package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.request.resource.FlussTopicRequest;
import com.rayflow.server.model.response.resource.FlussTopicResponse;
import com.rayflow.server.model.response.resource.FlussTopicStatsResponse;
import com.rayflow.server.model.entity.FlussTopic;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlussTopicService;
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

/**
 * Fluss 管理
 */
@Tag(name = "Fluss Management")
@RestController
@RequestMapping("/api/fluss/topics")
@RequiredArgsConstructor
@RequireWorkspacePermission("fluss")
public class FlussController {

    private final FlussTopicService flussTopicService;

    @Operation(summary = "获取 Topic 统计", operationId = "getFlussTopicStats")
    @GetMapping("/stats")
    public R<FlussTopicStatsResponse> stats(@RequestParam Long clusterId) {
        return R.ok(flussTopicService.topicStats(clusterId));
    }

    @Operation(summary = "获取 Topic 列表", operationId = "listFlussTopics")
    @GetMapping
    public R<PageResponse<FlussTopicResponse>> list(
            @RequestParam(name = "clusterId", required = false) Long clusterId,
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(flussTopicService.listTopics(clusterId), FlussTopicResponse::from));
        }
        IPage<FlussTopic> topics = flussTopicService.pageTopics(
                clusterId,
                pagination.toPage()
        );
        return R.ok(PageResponse.fromPage(topics, FlussTopicResponse::from));
    }

    @Operation(summary = "获取 Topic 详情", operationId = "getFlussTopic")
    @GetMapping("/{id}")
    public R<FlussTopicResponse> detail(@PathVariable Long id) {
        return R.ok(FlussTopicResponse.from(flussTopicService.getRequired(id)));
    }

    @Operation(summary = "创建 Topic", operationId = "createFlussTopic")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlussTopicRequest request) {
        flussTopicService.createTopic(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Topic", operationId = "updateFlussTopic")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlussTopicRequest request) {
        flussTopicService.updateTopic(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "删除 Topic", operationId = "deleteFlussTopic")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flussTopicService.deleteTopic(id);
        return R.ok();
    }

}
