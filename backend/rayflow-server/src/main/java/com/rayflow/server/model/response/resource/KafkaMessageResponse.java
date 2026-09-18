package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class KafkaMessageResponse {
    private Integer partition;
    private Long offset;
    private Long timestamp;
    private String key;
    private String value;
}
