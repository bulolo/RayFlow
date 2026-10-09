package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.resource.KafkaConsumerGroupResponse;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.service.KafkaAdminService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Kafka Consumer Management")
@RestController
@RequestMapping("/api/kafka/consumers")
@RequiredArgsConstructor
@RequireWorkspacePermission("kafka")
public class KafkaConsumerController {

    private final KafkaAdminService kafkaAdminService;

    @Operation(summary = "获取 Kafka Consumer Group 列表", operationId = "listKafkaConsumers")
    @GetMapping
    public R<PageResponse<KafkaConsumerGroupResponse>> list(
            @RequestParam(name = "clusterId") Long clusterId,
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        return R.ok(kafkaAdminService.listConsumerGroups(clusterId, pagination, keyword));
    }
}
