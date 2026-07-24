package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.Map;

@Data
public class KafkaTopicRequest {

    @NotNull(message = "Kafka 集群 ID 不能为空")
    private Long clusterId;

    @NotBlank(message = "Topic 名称不能为空")
    @Size(max = 249, message = "Topic 名称不能超过 249 字符")
    private String topicName;

    @Min(value = 1, message = "分区数不能小于 1")
    @Max(value = 4096, message = "分区数不能超过 4096")
    private Integer partitions = 1;

    @Min(value = 1, message = "副本数不能小于 1")
    @Max(value = 9, message = "副本数不能超过 9")
    private Short replicationFactor = 1;

    private Map<String, String> configs;
}
