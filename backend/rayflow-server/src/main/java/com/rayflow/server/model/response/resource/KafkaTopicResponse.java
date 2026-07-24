package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

import java.util.Map;

@Data
@Builder
public class KafkaTopicResponse {

    private String topicName;
    private Integer partitionCount;
    private Integer replicationFactor;
    private Integer outOfSyncReplicaCount;
    private Long segmentSizeBytes;
    private Integer segmentCount;
    private Long messageCount;
    private Boolean internal;
    private String cleanupPolicy;
    private String retentionMs;
    private Map<String, String> configs;
}
