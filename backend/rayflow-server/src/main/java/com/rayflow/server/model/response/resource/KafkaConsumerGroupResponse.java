package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class KafkaConsumerGroupResponse {

    private String groupId;
    private String state;
    private Integer memberCount;
    private Integer topicCount;
    private Long consumerLag;
    private Integer coordinatorId;
}
