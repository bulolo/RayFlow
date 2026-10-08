package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.Map;

@Data
public class KafkaTopicConfigUpdateRequest {

    @NotNull(message = "Topic 配置不能为空")
    @Size(max = 200, message = "Topic 配置项不能超过 200 个")
    private Map<String, String> configs;
}
