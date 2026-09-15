package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;

/** Gateway-only resource policy; leaves JM/TM resources untouched. */
public final class GatewayResourcePolicy {
    private GatewayResourcePolicy() {}
    public record Spec(double cpuRequest, double cpuLimit, int memoryRequestMiB, int memoryLimitMiB, int heapMiB) {}

    public static Spec resolve(FlinkCluster cluster) {
        var spec = new Spec(cluster.getGatewayCpuRequest() == null ? 0.25 : cluster.getGatewayCpuRequest(),
                cluster.getGatewayCpuLimit() == null ? 0.5 : cluster.getGatewayCpuLimit(),
                cluster.getGatewayMemoryRequestMiB() == null ? 1024 : cluster.getGatewayMemoryRequestMiB(),
                cluster.getGatewayMemoryLimitMiB() == null ? 1024 : cluster.getGatewayMemoryLimitMiB(),
                cluster.getGatewayHeapMiB() == null ? 512 : cluster.getGatewayHeapMiB());
        KubernetesResourceSpecPolicy.validateCpu(spec.cpuRequest(), "Gateway CPU 请求");
        KubernetesResourceSpecPolicy.validateCpu(spec.cpuLimit(), "Gateway CPU 上限");
        if (spec.cpuRequest() > spec.cpuLimit()) {
            throw invalid("Gateway CPU 请求不能大于上限");
        }
        if (spec.memoryRequestMiB() < 256 || spec.memoryLimitMiB() > 1048576 || spec.memoryRequestMiB() > spec.memoryLimitMiB()) {
            throw invalid("Gateway 内存请求必须 ≥ 256 MiB，且请求 ≤ 上限 ≤ 1048576 MiB");
        }
        if (spec.heapMiB() < 64 || spec.heapMiB() > spec.memoryLimitMiB() - 128) {
            throw invalid("Gateway JVM 堆至少 64 MiB，且需为容器非堆内存预留至少 128 MiB；实际负载可能需要更多");
        }
        return spec;
    }
    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }

    public static void discardDisabledDraft(FlinkCluster cluster) {
        if (!Boolean.FALSE.equals(cluster.getGatewayAutoStart())) return;
        // Preserve valid saved/imported specs even when automatic startup is disabled.
        try {
            resolve(cluster);
            return;
        } catch (BusinessException ignored) {
            // An invalid hidden draft must not prevent saving unrelated Session settings.
        }
        cluster.setGatewayCpuRequest(null);
        cluster.setGatewayCpuLimit(null);
        cluster.setGatewayMemoryRequestMiB(null);
        cluster.setGatewayMemoryLimitMiB(null);
        cluster.setGatewayHeapMiB(null);
    }
}
