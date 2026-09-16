package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.enums.ResourceStatus;
import org.springframework.util.StringUtils;

import java.util.regex.Pattern;

final class FlinkClusterRuntimePolicy {

    private static final Pattern IMAGE_VERSION_PATTERN = Pattern.compile("^\\d+\\.\\d+(\\.\\d+)?");

    private FlinkClusterRuntimePolicy() {
    }

    static boolean isKubernetesApplication(FlinkCluster cluster) {
        return "kubernetes".equalsIgnoreCase(cluster.getClusterType())
                && "application".equalsIgnoreCase(cluster.getDeploymentMode());
    }

    static String resolveGatewayStatus(String gatewayAddress) {
        return gatewayAddress == null || gatewayAddress.isBlank()
                ? ResourceStatus.NOT_CONFIGURED.value()
                : ResourceStatus.UNREACHABLE.value();
    }

    static boolean isSupportedFlinkVersion(String flinkVersion) {
        return flinkVersion != null && flinkVersion.trim().startsWith("2.");
    }

    static void normalizeRuntimeFields(FlinkCluster cluster) {
        if (cluster.getClusterType() == null || cluster.getClusterType().isBlank()) {
            cluster.setClusterType("standalone");
        }
        if ("kubernetes".equalsIgnoreCase(cluster.getClusterType())) {
            if (!StringUtils.hasText(cluster.getImage())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 运行时必须配置 Flink 基础镜像");
            }
            if (!StringUtils.hasText(cluster.getDeploymentMode())) cluster.setDeploymentMode("application");
            if (!"application".equalsIgnoreCase(cluster.getDeploymentMode())
                    && !"session".equalsIgnoreCase(cluster.getDeploymentMode())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kubernetes 部署模式必须为 Application 或 Session");
            }
            if (cluster.getServiceExposureType() == null || cluster.getServiceExposureType().isBlank()) {
                cluster.setServiceExposureType("CLUSTER_IP");
            }
            if (!FlinkK8sMode.isSession(cluster)) cluster.setAddress(null);
            if (FlinkK8sMode.isSession(cluster) && !StringUtils.hasText(cluster.getNamespaceName())) {
                cluster.setNamespaceName("default");
            }
            cluster.setGatewayAddress(null);
            cluster.setGatewayStatus(ResourceStatus.NOT_CONFIGURED.value());
            if (cluster.getFlinkVersion() == null || cluster.getFlinkVersion().isBlank()) {
                cluster.setFlinkVersion(extractVersionFromImage(cluster.getImage()));
            }
            applyKubernetesDefaults(cluster);
            cluster.setFlinkConfig(RuntimeFlinkConfiguration.normalize(cluster.getFlinkConfig()));
            if (!FlinkK8sMode.isSession(cluster) || !"RUNTIME_MANAGED".equalsIgnoreCase(cluster.getJarBaseline())) {
                cluster.setJarBaseline("UNKNOWN");
            }
        } else {
            cluster.setClusterType("standalone");
            cluster.setDeploymentMode("session");
            cluster.setNamespaceName(null);
            cluster.setServiceAccount(null);
            cluster.setServiceExposureType(null);
            cluster.setKubeConfigRef(null);
            cluster.setPodTemplate(null);
            cluster.setFlinkConfig("{}");
            cluster.setDefaultJobManagerMemory(null);
            cluster.setDefaultJobManagerCpu(null);
            cluster.setDefaultTaskManagerMemory(null);
            cluster.setDefaultTaskManagerCpu(null);
            cluster.setDefaultTaskSlots(null);
            if (!"RUNTIME_MANAGED".equalsIgnoreCase(cluster.getJarBaseline())) {
                cluster.setJarBaseline("UNKNOWN");
            }
        }
        if (cluster.getImagePullPolicy() == null || cluster.getImagePullPolicy().isBlank()) {
            cluster.setImagePullPolicy("IfNotPresent");
        }
    }

    static String extractVersionFromImage(String image) {
        if (image != null && !image.isBlank()) {
            String trimmed = image.trim();
            int colonIndex = trimmed.lastIndexOf(':');
            if (colonIndex != -1 && colonIndex < trimmed.length() - 1) {
                String tag = trimmed.substring(colonIndex + 1);
                java.util.regex.Matcher matcher = IMAGE_VERSION_PATTERN.matcher(tag);
                if (matcher.find()) {
                    return matcher.group();
                }
            }
        }
        return "2.2.1";
    }

    static void validateRuntimeFields(FlinkCluster cluster) {
        if (cluster.getMaxTaskManagers() != null) {
            if (!FlinkK8sMode.isSession(cluster) || cluster.getMaxTaskManagers() < 1 || cluster.getMaxTaskManagers() > 1024) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "最大 TaskManager 数量仅适用于 K8s Session，必须为 1～1024");
            }
            if (cluster.getDefaultTaskSlots() == null || cluster.getDefaultTaskSlots() < 1 || cluster.getDefaultTaskSlots() > 1024) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "每个 TM Slots 必须为 1～1024");
            }
        }
        if (FlinkK8sMode.isSession(cluster) && !Boolean.FALSE.equals(cluster.getGatewayAutoStart())) GatewayResourcePolicy.resolve(cluster);
        if ("kubernetes".equalsIgnoreCase(cluster.getClusterType())) {
            if (FlinkK8sMode.isSession(cluster) && !isSupportedFlinkVersion(cluster.getFlinkVersion())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kubernetes Session 仅支持 Flink 2.x，请检查镜像和版本");
            }
            KubernetesResourceSpecPolicy.validateCpu(cluster.getDefaultJobManagerCpu(), "JM CPU");
            KubernetesResourceSpecPolicy.validateCpu(cluster.getDefaultTaskManagerCpu(), "TM CPU");
            String exposureType = cluster.getServiceExposureType();
            if (!"CLUSTER_IP".equalsIgnoreCase(exposureType)
                    && !"NODE_PORT".equalsIgnoreCase(exposureType)
                    && !"LOAD_BALANCER".equalsIgnoreCase(exposureType)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 服务对外类型仅支持 ClusterIP、NodePort、LoadBalancer");
            }
            KubernetesResourceSpecPolicy.validateMemoryQuantity(cluster.getDefaultJobManagerMemory(), "默认 JM 内存");
            KubernetesResourceSpecPolicy.validateMemoryQuantity(cluster.getDefaultTaskManagerMemory(), "默认 TM 内存");
            RuntimeFlinkConfiguration.validateJobManagerMemory(
                    RuntimeFlinkConfiguration.parseRuntime(cluster.getFlinkConfig()), cluster.getDefaultJobManagerMemory());
            return;
        }
        if (cluster.getAddress() == null || cluster.getAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone 运行时必须填写 REST 地址");
        }
        if (cluster.getGatewayAddress() == null || cluster.getGatewayAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone 运行时必须填写 SQL Gateway 地址");
        }
    }

    static boolean sameValue(String left, String right) {
        String normalizedLeft = left == null ? "" : left.trim();
        String normalizedRight = right == null ? "" : right.trim();
        return normalizedLeft.equals(normalizedRight);
    }

    private static void applyKubernetesDefaults(FlinkCluster cluster) {
        if (cluster.getDefaultJobManagerMemory() == null || cluster.getDefaultJobManagerMemory().isBlank()) {
            cluster.setDefaultJobManagerMemory("1024Mi");
        }
        if (cluster.getDefaultJobManagerCpu() == null || cluster.getDefaultJobManagerCpu() <= 0) {
            cluster.setDefaultJobManagerCpu(1.0d);
        }
        if (cluster.getDefaultTaskManagerMemory() == null || cluster.getDefaultTaskManagerMemory().isBlank()) {
            cluster.setDefaultTaskManagerMemory("1024Mi");
        }
        if (cluster.getDefaultTaskManagerCpu() == null || cluster.getDefaultTaskManagerCpu() <= 0) {
            cluster.setDefaultTaskManagerCpu(1.0d);
        }
        if (cluster.getDefaultTaskSlots() == null || cluster.getDefaultTaskSlots() <= 0) {
            cluster.setDefaultTaskSlots(1);
        }
    }

}
