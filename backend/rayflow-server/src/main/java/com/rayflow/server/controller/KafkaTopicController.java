package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.KafkaTopicRequest;
import com.rayflow.server.model.request.resource.KafkaTopicConfigUpdateRequest;
import com.rayflow.server.model.response.resource.KafkaTopicResponse;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.service.KafkaAdminService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import com.rayflow.server.model.response.resource.KafkaMessageResponse;
import java.util.List;

@Tag(name = "Kafka Topic Management")
@RestController
@RequestMapping("/api/kafka/topics")
@RequiredArgsConstructor
@RequireWorkspacePermission("kafka")
public class KafkaTopicController {

    private final KafkaAdminService kafkaAdminService;

    @Operation(summary = "获取 Kafka Topic 列表", operationId = "listKafkaTopics")
    @GetMapping
    public R<PageResponse<KafkaTopicResponse>> list(
            @RequestParam(name = "clusterId") Long clusterId,
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "cleanupPolicy", required = false) String cleanupPolicy) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        return R.ok(kafkaAdminService.listTopics(clusterId, pagination, keyword, cleanupPolicy));
    }

    @Operation(summary = "创建 Kafka Topic", operationId = "createKafkaTopic")
    @PostMapping
    @RequireWorkspacePermission("kafka:topic")
    public R<Void> create(@Valid @RequestBody KafkaTopicRequest request) {
        kafkaAdminService.createTopic(request);
        return R.ok();
    }

    @Operation(summary = "修改 Kafka Topic 配置", operationId = "updateKafkaTopicConfigs")
    @PutMapping("/{topicName}/configs")
    @RequireWorkspacePermission("kafka:topic-config")
    public R<Void> updateConfigs(
            @RequestParam(name = "clusterId") Long clusterId,
            @PathVariable String topicName,
            @Valid @RequestBody KafkaTopicConfigUpdateRequest request) {
        kafkaAdminService.updateTopicConfigs(clusterId, topicName, request.getConfigs());
        return R.ok();
    }

    @Operation(summary = "删除 Kafka Topic", operationId = "deleteKafkaTopic")
    @DeleteMapping("/{topicName}")
    @RequireWorkspacePermission("kafka:topic")
    public R<Void> delete(@RequestParam(name = "clusterId") Long clusterId, @PathVariable String topicName) {
        kafkaAdminService.deleteTopic(clusterId, topicName);
        return R.ok();
    }

    @Operation(summary = "读取 Kafka Topic 消息", operationId = "readKafkaTopicMessages")
    @GetMapping("/{topicName}/messages")
    public R<List<KafkaMessageResponse>> messages(
            @RequestParam(name = "clusterId") Long clusterId,
            @PathVariable String topicName,
            @RequestParam(name = "partition", required = false) Integer partition,
            @RequestParam(name = "offset", required = false) Long offset,
            @RequestParam(name = "seekType", defaultValue = "BEGINNING") String seekType,
            @RequestParam(name = "q", required = false) String query,
            @RequestParam(name = "limit", defaultValue = "100") Integer limit) {
        return R.ok(kafkaAdminService.readMessages(clusterId, topicName, partition, offset, seekType, query, limit));
    }
}
