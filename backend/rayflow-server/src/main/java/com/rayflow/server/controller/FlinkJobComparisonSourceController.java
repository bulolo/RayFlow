package com.rayflow.server.controller;
import com.rayflow.common.result.R;
import com.rayflow.server.model.request.flink.FlinkJobComparisonSourceRequest;
import com.rayflow.server.model.response.flink.*;
import com.rayflow.server.service.FlinkJobComparisonSourceService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
@RestController @RequestMapping("/api/flink/job-comparison-source") @RequiredArgsConstructor
public class FlinkJobComparisonSourceController {
    private final FlinkJobComparisonSourceService service;
    @Operation(summary = "获取作业差异对比来源", operationId = "getFlinkJobComparisonSource")
    @GetMapping public R<FlinkJobComparisonSourceResponse> get() { return R.ok(service.get()); }
    @Operation(summary = "保存作业差异对比来源", operationId = "saveFlinkJobComparisonSource")
    @PutMapping public R<FlinkJobComparisonSourceResponse> save(@Valid @RequestBody FlinkJobComparisonSourceRequest request) { return R.ok(service.save(request)); }
    @Operation(summary = "清空作业差异对比来源", operationId = "deleteFlinkJobComparisonSource")
    @DeleteMapping public R<Void> delete() {
        service.clear();
        return R.ok();
    }
    @Operation(summary = "测试作业差异对比来源", operationId = "testFlinkJobComparisonSource")
    @PostMapping("/test") public R<FlinkJobExportDocument> test() { return R.ok(service.test()); }
    @Operation(summary = "实时对比已配置来源", operationId = "compareConfiguredFlinkJobSource")
    @GetMapping("/comparison") public R<FlinkJobComparisonResponse> compare() { return R.ok(service.compare()); }
}
