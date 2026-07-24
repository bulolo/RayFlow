package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class KafkaTopicPartitionResponse {

    private Integer partition;
    private Integer leader;
    private List<Integer> replicas;
    private List<Integer> inSyncReplicas;
    private Long earliestOffset;
    private Long latestOffset;
    private Long messageCount;
}
