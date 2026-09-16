package com.rayflow.server.converter;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.request.flink.FlinkClusterRequest;

public final class FlinkClusterConverter {

    private FlinkClusterConverter() {
    }

    public static FlinkCluster toEntity(FlinkClusterRequest request) {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterName(request.getClusterName());
        cluster.setClusterType(request.getClusterType());
        cluster.setDeploymentMode(request.getDeploymentMode());
        cluster.setAddress(request.getAddress());
        cluster.setGatewayAddress(request.getGatewayAddress());
        cluster.setFlinkVersion(request.getFlinkVersion());
        cluster.setNamespaceName(request.getNamespaceName());
        cluster.setServiceAccount(request.getServiceAccount());
        cluster.setImage(request.getImage());
        cluster.setImagePullPolicy(request.getImagePullPolicy());
        cluster.setServiceExposureType(request.getServiceExposureType());
        cluster.setGatewayAutoStart(request.getGatewayAutoStart());
        cluster.setGatewayCpuRequest(request.getGatewayCpuRequest());
        cluster.setGatewayCpuLimit(request.getGatewayCpuLimit());
        cluster.setGatewayMemoryRequestMiB(request.getGatewayMemoryRequestMiB());
        cluster.setGatewayMemoryLimitMiB(request.getGatewayMemoryLimitMiB());
        cluster.setGatewayHeapMiB(request.getGatewayHeapMiB());
        cluster.setKubeConfigRef(request.getKubeConfigRef());
        cluster.setPodTemplate(request.getPodTemplate());
        cluster.setFlinkConfig(request.getFlinkConfig());
        cluster.setDefaultParallelism(request.getDefaultParallelism());
        cluster.setDefaultJobManagerMemory(request.getDefaultJobManagerMemory());
        cluster.setDefaultJobManagerCpu(request.getDefaultJobManagerCpu());
        cluster.setDefaultTaskManagerMemory(request.getDefaultTaskManagerMemory());
        cluster.setDefaultTaskManagerCpu(request.getDefaultTaskManagerCpu());
        cluster.setDefaultTaskSlots(request.getDefaultTaskSlots());
        cluster.setMaxTaskManagers(request.getMaxTaskManagers());
        cluster.setMaxTaskManagersSpecified(request.isMaxTaskManagersSpecified());
        cluster.setCheckpointDir(request.getCheckpointDir());
        cluster.setSavepointDir(request.getSavepointDir());
        cluster.setJarBaseline(request.getJarBaseline());
        cluster.setDescription(request.getDescription());
        cluster.setStatus(request.getStatus() == null ? ResourceStatus.UNREACHABLE.value() : request.getStatus());
        return cluster;
    }
}
