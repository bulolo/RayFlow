package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class KafkaTopicConfigResponse {

    private String name;
    private String value;
    private String source;
    private Boolean readOnly;
}
