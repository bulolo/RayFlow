package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.FlussTopicRequest;
import com.rayflow.server.model.entity.FlussTopic;
import com.rayflow.server.service.FlussTopicService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Fluss 管理
 */
@Tag(name = "Fluss Management")
@RestController
@RequestMapping("/api/fluss/topics")
@RequiredArgsConstructor
public class FlussController {

    private final FlussTopicService flussTopicService;

    @Operation(summary = "获取 Topic 列表", operationId = "listFlussTopics")
    @GetMapping
    public R<List<FlussTopic>> list(@RequestParam(required = false) Long catalogId) {
        if (catalogId != null) {
            return R.ok(flussTopicService.lambdaQuery().eq(FlussTopic::getCatalogId, catalogId).list());
        }
        return R.ok(flussTopicService.list());
    }

    @Operation(summary = "获取 Topic 详情", operationId = "getFlussTopic")
    @GetMapping("/{id}")
    public R<FlussTopic> detail(@PathVariable Long id) {
        return R.ok(flussTopicService.getById(id));
    }

    @Operation(summary = "创建 Topic", operationId = "createFlussTopic")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlussTopicRequest request) {
        flussTopicService.save(toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Topic", operationId = "updateFlussTopic")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlussTopicRequest request) {
        FlussTopic topic = toEntity(request);
        topic.setId(id);
        flussTopicService.updateById(topic);
        return R.ok();
    }

    @Operation(summary = "删除 Topic", operationId = "deleteFlussTopic")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flussTopicService.removeById(id);
        return R.ok();
    }

    private static FlussTopic toEntity(FlussTopicRequest request) {
        FlussTopic topic = new FlussTopic();
        BeanUtils.copyProperties(request, topic);
        return topic;
    }
}
