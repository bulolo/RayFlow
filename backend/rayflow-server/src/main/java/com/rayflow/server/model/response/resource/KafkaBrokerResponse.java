package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class KafkaBrokerResponse {

    private Integer brokerId;
    private String host;
    private Integer port;
    private String rack;
    private Boolean controller;
    private Long diskUsageBytes;
    private Integer segmentCount;
    private Integer partitionCount;
    private Double partitionSkewPercent;
    private Integer leaderCount;
    private Double leaderSkewPercent;
    private Integer onlinePartitionCount;
    private Integer clusterBrokerCount;
    private Integer clusterActiveControllerId;
    private Integer clusterPartitionCount;
    private Integer clusterOnlinePartitionCount;
    private Integer clusterUnderReplicatedPartitionCount;
    private Integer clusterInSyncReplicaCount;
    private Integer clusterOutOfSyncReplicaCount;
    private String clusterVersion;
}
