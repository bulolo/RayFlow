package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkCluster;

public final class FlinkRuntimeMode {

    private FlinkRuntimeMode() {
    }

    public static boolean isSession(FlinkCluster cluster) {
        return cluster != null && "session".equalsIgnoreCase(cluster.getDeploymentMode());
    }
}
