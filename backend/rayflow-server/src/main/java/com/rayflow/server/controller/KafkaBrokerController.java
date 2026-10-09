package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.resource.KafkaBrokerResponse;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.KafkaAdminService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Kafka Broker Management")
@RestController
@RequestMapping("/api/kafka/brokers")
@RequiredArgsConstructor
@RequireWorkspacePermission("kafka")
public class KafkaBrokerController {

    private final KafkaAdminService kafkaAdminService;

    @Operation(summary = "获取 Kafka Broker 列表", operationId = "listKafkaBrokers")
    @GetMapping
    public R<PageResponse<KafkaBrokerResponse>> list(@RequestParam(name = "clusterId") Long clusterId) {
        return R.ok(PageResponse.fromList(kafkaAdminService.listBrokers(clusterId)));
    }
}
