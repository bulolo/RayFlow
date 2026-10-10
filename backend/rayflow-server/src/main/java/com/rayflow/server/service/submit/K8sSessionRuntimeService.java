package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.service.FlinkK8sMode;
import com.rayflow.flink.client.FlinkRestClient;
import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import io.fabric8.kubernetes.api.model.Service;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Component
@RequiredArgsConstructor
public class K8sSessionRuntimeService {
    private final KubernetesClientFactory clientFactory;
    private final K8sFlinkDeploymentManifestBuilder manifestBuilder;
    private final K8sOperatorPreflightService preflightService;
    private final RayflowFlinkProperties flinkProperties;

    public static String deploymentName(FlinkCluster cluster) {
        return "rayflow-session-t" + cluster.getTenantId() + "-r" + cluster.getId();
    }

    private static ResourceDefinitionContext context() {
        return new ResourceDefinitionContext.Builder().withGroup("flink.apache.org").withVersion("v1beta1")
                .withKind("FlinkDeployment").withPlural("flinkdeployments").withNamespaced(true).build();
    }

    private KubernetesClient client(FlinkCluster cluster) {
        if (!FlinkK8sMode.isSession(cluster)) throw invalid("仅 Kubernetes Session 支持此操作");
        return clientFactory.create(cluster, cluster.getNamespaceName());
    }

    private GenericKubernetesResource resource(KubernetesClient client, FlinkCluster cluster) {
        var resource = client.genericKubernetesResources(context()).inNamespace(cluster.getNamespaceName())
                .withName(deploymentName(cluster)).get();
        if (resource != null) {
            Map<String, String> labels = resource.getMetadata().getLabels();
            if (labels == null || !String.valueOf(cluster.getId()).equals(labels.get("rayflow.io/runtime-id"))
                    || !String.valueOf(cluster.getTenantId()).equals(labels.get("rayflow.io/tenant-id"))
                    || resource.get("spec", "job") != null) {
                throw invalid("同名 K8s 资源不属于此 Session 运行时，拒绝操作");
            }
        }
        return resource;
    }

    public boolean exists(FlinkCluster cluster) {
        try (var client = client(cluster)) { return resource(client, cluster) != null || K8sSessionGateway.resourcesPresent(client, cluster); }
    }

    public boolean start(FlinkCluster cluster) {
        preflightService.preflight(cluster);
        try (var client = client(cluster)) {
            var existing = resource(client, cluster);
            if (existing != null) {
                if (existing.getMetadata().getDeletionTimestamp() != null) throw invalid("Session 正在停止，请等待资源清理完成");
                if (Boolean.TRUE.equals(cluster.getPendingRestart())) throw invalid("Session 配置已修改待重启，请先停止 Session 并等待资源清理完成，再启动以应用新配置");
                if (!Boolean.FALSE.equals(cluster.getGatewayAutoStart())) K8sSessionGateway.ensure(client, cluster, existing);
                return false; // Idempotent start must never replace a running shared cluster.
            }
            if (K8sSessionGateway.resourcesPresent(client, cluster)) throw invalid("同名 SQL Gateway 资源尚未清理，请等待清理完成再启动 Session");
            String manifest = manifestBuilder.buildSession(cluster, deploymentName(cluster));
            client.load(new ByteArrayInputStream(manifest.getBytes(StandardCharsets.UTF_8)))
                    .inNamespace(cluster.getNamespaceName()).create();
            var created = resource(client, cluster);
            if (created == null) throw invalid("Session 资源尚未可见，请重试启动以补建 SQL Gateway");
            if (!Boolean.FALSE.equals(cluster.getGatewayAutoStart())) K8sSessionGateway.ensure(client, cluster, created);
            return true;
        }
    }

    public record SessionStatus(String status, String address, String gatewayStatus, String gatewayAddress, String failureReason) {
        public SessionStatus(String status, String address, String failureReason) {
            this(status, address, "NOT_CONFIGURED", null, failureReason);
        }
    }

    public SessionStatus status(FlinkCluster cluster) {
        try (var client = client(cluster)) {
            var resource = resource(client, cluster);
            if (resource == null) {
                return K8sSessionGateway.resourcesPresent(client, cluster)
                        ? new SessionStatus("STOPPING", null, "等待 SQL Gateway 资源清理；若持续不结束请检查资源归属及 Kubernetes 垃圾回收")
                        : new SessionStatus("STOPPED", null, "Session 尚未启动或已停止");
            }
            if (resource.getMetadata().getDeletionTimestamp() != null) return new SessionStatus("STOPPING", null, "STOPPING", null, "Session 正在停止");
            var gateway = K8sSessionGateway.status(client, cluster, resource, flinkProperties);
            String address = null;
            try {
                Object error = resource.get("status", "error");
                if (error != null && !error.toString().isBlank()) return withGateway("UNREACHABLE", null, error.toString(), gateway);
                if (!"READY".equals(resource.get("status", "jobManagerDeploymentStatus"))) {
                    return withGateway("STARTING", null, "Session 正在启动，等待 JobManager 就绪", gateway);
                }
                address = restAddress(client, cluster);
                var probe = new FlinkRestClient(address, Math.min(5000, flinkProperties.restConnectTimeoutMs()),
                        Math.min(10000, flinkProperties.restReadTimeoutMs())).probeCluster();
                if (!probe.isHealthy()) {
                    return withGateway("UNREACHABLE", address, "Session 已部署，但后端无法连接 REST 地址；集群外部署请使用可达的 NodePort / LoadBalancer", gateway);
                }
                if (probe.getFlinkVersion() == null || !probe.getFlinkVersion().startsWith("2.")) {
                    return withGateway("UNREACHABLE", address, "Session 实际运行版本不是支持的 Flink 2.x", gateway);
                }
                return new SessionStatus("RUNNING", address, gateway.status(), gateway.address(), gateway.message());
            } catch (Exception e) {
                return withGateway("UNREACHABLE", address, e.getMessage(), gateway);
            }
        }
    }

    private static SessionStatus withGateway(String status, String address, String reason, K8sSessionGateway.Status gateway) {
        return new SessionStatus(status, address, gateway.status(), gateway.address(),
                gateway.message() == null ? reason : reason + "；" + gateway.message());
    }

    public void stop(FlinkCluster cluster) {
        try (var client = client(cluster)) {
            var resource = resource(client, cluster);
            if (resource == null || resource.getMetadata().getDeletionTimestamp() != null) return;
            // Also reject jobs submitted outside RayFlow. If REST cannot be checked,
            // fail closed instead of destroying a shared runtime with unknown jobs.
            String address = restAddress(client, cluster);
            Map<String, Object> overview = new FlinkRestClient(address,
                    flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).getJobsOverview();
            assertNoActiveJobs(overview);
            client.genericKubernetesResources(context()).inNamespace(cluster.getNamespaceName())
                    .withName(deploymentName(cluster)).delete();
        }
    }

    public void controlGateway(FlinkCluster cluster, boolean start) {
        try (var client = client(cluster)) {
            var owner = resource(client, cluster);
            if (owner == null || owner.getMetadata().getDeletionTimestamp() != null) throw invalid("Session 未启动或正在停止");
            if (start) K8sSessionGateway.start(client, cluster, owner);
            else K8sSessionGateway.stop(client, cluster, owner);
        }
    }

    static void assertNoActiveJobs(Map<String, Object> overview) {
        if (overview == null || !(overview.get("jobs") instanceof List<?> jobs)) throw invalid("无法确认 Session 作业状态，拒绝停止");
        Set<String> terminal = Set.of("FINISHED", "FAILED", "CANCELED", "CANCELLED", "SUSPENDED");
        if (jobs.stream().anyMatch(job -> !(job instanceof Map<?, ?> m) || !terminal.contains(String.valueOf(m.get("state"))))) {
            throw invalid("Session 中仍有运行或等待中的作业，请先停止作业");
        }
    }

    private String restAddress(KubernetesClient client, FlinkCluster cluster) {
        Service service = client.services().inNamespace(cluster.getNamespaceName()).withName(deploymentName(cluster) + "-rest").get();
        if (service == null || service.getSpec() == null) throw invalid("Session REST Service 尚未就绪");
        return serviceAddress(client, cluster, service, "rest");
    }

    static String serviceAddress(KubernetesClient client, FlinkCluster cluster, Service service, String portName) {
        var port = service.getSpec().getPorts().stream().filter(p -> portName.equals(p.getName())).findFirst()
                .orElseThrow(() -> invalid("Session 服务端口不存在: " + portName));
        String host;
        int number = port.getPort();
        switch (service.getSpec().getType()) {
            case "NodePort" -> {
                host = client.getMasterUrl().getHost();
                if (port.getNodePort() == null) throw invalid("Session NodePort 尚未分配");
                number = port.getNodePort();
            }
            case "LoadBalancer" -> {
                if (service.getStatus() == null || service.getStatus().getLoadBalancer() == null
                        || service.getStatus().getLoadBalancer().getIngress().isEmpty()) throw invalid("Session LoadBalancer 地址尚未分配");
                var ingress = service.getStatus().getLoadBalancer().getIngress().get(0);
                host = ingress.getIp() == null ? ingress.getHostname() : ingress.getIp();
            }
            default -> host = service.getMetadata().getName() + "." + cluster.getNamespaceName() + ".svc";
        }
        try { return new URI("http", null, host, number, null, null, null).toString(); }
        catch (Exception e) { throw invalid("无法解析 Session REST 地址"); }
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }
}
