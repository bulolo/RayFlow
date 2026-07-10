package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;

public final class FlinkK8sMode {

    private FlinkK8sMode() {
    }

    public static boolean isApplication(FlinkCluster cluster) {
        return cluster != null
                && "kubernetes".equalsIgnoreCase(cluster.getClusterType())
                && "application".equalsIgnoreCase(cluster.getDeploymentMode());
    }

    public static boolean isApplication(FlinkJob job) {
        return job != null
                && ("K8S_APPLICATION".equalsIgnoreCase(job.getSubmitType())
                || "k8s-application".equalsIgnoreCase(job.getExecutionMode()));
    }
}
