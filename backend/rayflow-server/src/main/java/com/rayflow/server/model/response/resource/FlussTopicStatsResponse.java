package com.rayflow.server.model.response.resource;

import lombok.Data;

@Data
public class FlussTopicStatsResponse {
    private long topicCount;
    private long namespaceCount;
    private long bucketCount;
    private long replicaCount;
}
