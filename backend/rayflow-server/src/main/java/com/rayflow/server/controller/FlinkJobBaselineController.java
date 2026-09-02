package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.flink.FlinkJobBaselineRequest;
import com.rayflow.server.model.response.flink.FlinkJobBaselineResponse;
import com.rayflow.server.model.response.flink.FlinkJobBaselineStateResponse;
import com.rayflow.server.model.response.flink.FlinkJobComparisonResponse;
import com.rayflow.server.service.FlinkJobBaselineService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@Tag(name = "Flink Job Baseline Comparison")
@RestController
@RequestMapping("/api/flink/job-baselines")
@RequiredArgsConstructor
public class FlinkJobBaselineController {
    private final FlinkJobBaselineService baselineService;

    @Operation(summary = "保存生产草稿基线", operationId = "saveFlinkJobBaseline")
    @PostMapping
    public R<FlinkJobBaselineResponse> save(@Valid @RequestBody FlinkJobBaselineRequest request) {
        return R.ok(baselineService.save(request));
    }

    @Operation(summary = "获取当前生产草稿基线", operationId = "getActiveFlinkJobBaseline")
    @GetMapping("/active")
    public R<FlinkJobBaselineStateResponse> active() {
        return R.ok(FlinkJobBaselineStateResponse.builder()
                .activeBaseline(baselineService.active())
                .build());
    }

    @Operation(summary = "查询生产草稿基线历史", operationId = "listFlinkJobBaselines")
    @GetMapping
    public R<List<FlinkJobBaselineResponse>> list() {
        return R.ok(baselineService.list());
    }

    @Operation(summary = "对比测试和生产 SQL 草稿", operationId = "compareFlinkJobBaseline")
    @GetMapping("/{id}/comparisons")
    public R<FlinkJobComparisonResponse> compare(@PathVariable Long id) {
        return R.ok(baselineService.compare(id));
    }
}
