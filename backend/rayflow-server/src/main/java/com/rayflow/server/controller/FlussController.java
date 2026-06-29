package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.entity.FlussTopic;
import com.rayflow.server.service.FlussTopicService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Fluss 管理
 */
@Tag(name = "Fluss 管理")
@RestController
@RequestMapping("/api/fluss/topics")
@RequiredArgsConstructor
public class FlussController {

    private final FlussTopicService flussTopicService;

    @Operation(summary = "获取 Topic 列表")
    @GetMapping
    public R<List<FlussTopic>> list() {
        return R.ok(flussTopicService.list());
    }

    @Operation(summary = "获取 Topic 详情")
    @GetMapping("/{id}")
    public R<FlussTopic> detail(@PathVariable Long id) {
        return R.ok(flussTopicService.getById(id));
    }

    @Operation(summary = "创建 Topic")
    @PostMapping
    public R<Void> create(@RequestBody FlussTopic topic) {
        flussTopicService.save(topic);
        return R.ok();
    }

    @Operation(summary = "更新 Topic")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @RequestBody FlussTopic topic) {
        topic.setId(id);
        flussTopicService.updateById(topic);
        return R.ok();
    }

    @Operation(summary = "删除 Topic")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flussTopicService.removeById(id);
        return R.ok();
    }
}
