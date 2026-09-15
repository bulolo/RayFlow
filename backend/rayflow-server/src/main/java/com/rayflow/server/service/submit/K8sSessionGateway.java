package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import io.fabric8.kubernetes.api.model.*;
import io.fabric8.kubernetes.api.model.apps.Deployment;
import io.fabric8.kubernetes.api.model.apps.DeploymentBuilder;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.utils.Serialization;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** A separate Gateway Pod owned by the Session CR: never rolls the shared JobManager. */
final class K8sSessionGateway {
    private K8sSessionGateway() {}

    static String name(FlinkCluster cluster) { return K8sSessionRuntimeService.deploymentName(cluster) + "-sql-gateway"; }

    static boolean resourcesPresent(KubernetesClient client, FlinkCluster cluster) {
        return client.apps().deployments().inNamespace(cluster.getNamespaceName()).withName(name(cluster)).get() != null
                || client.services().inNamespace(cluster.getNamespaceName()).withName(name(cluster)).get() != null;
    }

    static void ensure(KubernetesClient client, FlinkCluster cluster, GenericKubernetesResource owner) {
        var deployments = client.apps().deployments().inNamespace(cluster.getNamespaceName());
        var services = client.services().inNamespace(cluster.getNamespaceName());
        var deployment = deployments.withName(name(cluster)).get();
        var service = services.withName(name(cluster)).get();
        // Validate both before any write. Never adopt or overwrite a foreign resource.
        assertOwned(deployment, cluster, owner);
        assertOwned(service, cluster, owner);
        if (deployment == null) deployments.resource(deployment(cluster, owner)).create();
        if (service == null) services.resource(service(cluster, owner)).create();
    }

    static void assertOwned(HasMetadata resource, FlinkCluster cluster, GenericKubernetesResource owner) {
        if (resource == null) return;
        var metadata = resource.getMetadata();
        var labels = metadata.getLabels();
        if (labels == null || !String.valueOf(cluster.getId()).equals(labels.get("rayflow.io/runtime-id"))
                || !String.valueOf(cluster.getTenantId()).equals(labels.get("rayflow.io/tenant-id"))
                || metadata.getOwnerReferences() == null || metadata.getOwnerReferences().stream().noneMatch(ref ->
                    "FlinkDeployment".equals(ref.getKind()) && owner.getMetadata().getUid() != null
                    && owner.getMetadata().getUid().equals(ref.getUid()))) {
            throw invalid("同名 SQL Gateway 资源不属于此 Session，拒绝操作");
        }
        if (metadata.getDeletionTimestamp() != null) throw invalid("SQL Gateway 正在清理，请稍后重试");
    }

    record Status(String status, String address, String message) {}

    static void start(KubernetesClient client, FlinkCluster cluster, GenericKubernetesResource owner) {
        ensure(client, cluster, owner);
        var resource = client.apps().deployments().inNamespace(cluster.getNamespaceName()).withName(name(cluster));
        var deployment = resource.get();
        assertOwned(deployment, cluster, owner);
        if (deployment != null && Integer.valueOf(0).equals(deployment.getSpec().getReplicas())) {
            var desired = deployment(cluster, owner).getSpec().getTemplate().getSpec().getContainers().get(0);
            resource.edit(current -> {
                assertOwned(current, cluster, owner);
                if (!Integer.valueOf(0).equals(current.getSpec().getReplicas())) throw invalid("Gateway 状态已变化，请重新检查");
                var container = current.getSpec().getTemplate().getSpec().getContainers().stream()
                        .filter(c -> "sql-gateway".equals(c.getName())).findFirst()
                        .orElseThrow(() -> invalid("Gateway 容器不存在"));
                container.setResources(desired.getResources());
                var env = new ArrayList<>(container.getEnv());
                env.removeIf(e -> "FLINK_ENV_JAVA_OPTS_SQL_GATEWAY".equals(e.getName()));
                env.add(desired.getEnv().stream().filter(e -> "FLINK_ENV_JAVA_OPTS_SQL_GATEWAY".equals(e.getName())).findFirst().orElseThrow());
                container.setEnv(env);
                current.getSpec().setReplicas(1);
                return current;
            });
        }
    }

    static void stop(KubernetesClient client, FlinkCluster cluster, GenericKubernetesResource owner) {
        var resource = client.apps().deployments().inNamespace(cluster.getNamespaceName()).withName(name(cluster));
        var deployment = resource.get();
        assertOwned(deployment, cluster, owner);
        assertOwned(client.services().inNamespace(cluster.getNamespaceName()).withName(name(cluster)).get(), cluster, owner);
        if (deployment != null && !Integer.valueOf(0).equals(deployment.getSpec().getReplicas())) resource.scale(0);
    }

    static Status status(KubernetesClient client, FlinkCluster cluster, GenericKubernetesResource owner,
                         RayflowFlinkProperties properties) {
        String address = null;
        try {
            var deployment = client.apps().deployments().inNamespace(cluster.getNamespaceName()).withName(name(cluster)).get();
            var service = client.services().inNamespace(cluster.getNamespaceName()).withName(name(cluster)).get();
            assertOwned(deployment, cluster, owner);
            assertOwned(service, cluster, owner);
            if (deployment == null && service == null) return new Status("NOT_CONFIGURED", null, "SQL Gateway 尚未部署，请点击“启动 SQL Gateway”；不会重启 JobManager");
            if (deployment != null && Integer.valueOf(0).equals(deployment.getSpec().getReplicas())) {
                boolean stopping = deployment.getStatus() != null && deployment.getStatus().getReplicas() != null
                        && deployment.getStatus().getReplicas() > 0;
                return new Status(stopping ? "STOPPING" : "STOPPED", null,
                        stopping ? "SQL Gateway 正在停止；Session 保持运行" : null);
            }
            if (deployment == null || service == null) return new Status("UNREACHABLE", null, "SQL Gateway 资源不完整，请点击“补齐 Gateway 资源”");
            address = K8sSessionRuntimeService.serviceAddress(client, cluster, service, "sql-gateway");
            if (deployment.getStatus() == null || deployment.getStatus().getAvailableReplicas() == null
                    || deployment.getStatus().getAvailableReplicas() < 1) {
                String detail = startupProblem(client, cluster, owner, deployment);
                return new Status(detail == null ? "STARTING" : "UNREACHABLE", address,
                        detail == null ? "SQL Gateway 正在启动" : "SQL Gateway 启动受阻：" + detail);
            }
            boolean healthy = new FlinkSqlGatewayClient(address, Math.min(5000, properties.restConnectTimeoutMs()),
                    Math.min(10000, properties.restReadTimeoutMs())).isHealthy();
            return new Status(healthy ? "RUNNING" : "UNREACHABLE", address,
                    healthy ? null : "SQL Gateway 已部署，但后端无法连接，请检查服务暴露方式和网络");
        } catch (Exception e) {
            return new Status("UNREACHABLE", address, e.getMessage());
        }
    }

    private static String startupProblem(KubernetesClient client, FlinkCluster cluster,
                                         GenericKubernetesResource owner, Deployment deployment) {
        // Diagnostics must not prevent status checks when Pod read permissions are absent.
        try {
            var pods = client.pods().inNamespace(cluster.getNamespaceName()).withLabels(labels(cluster, owner)).list();
            if (pods != null) for (Pod pod : pods.getItems()) {
                if (pod.getMetadata().getDeletionTimestamp() != null) continue;
                String problem = podStartupProblem(pod);
                if (problem != null) return problem;
                if (!"Pending".equals(pod.getStatus() == null ? null : pod.getStatus().getPhase())
                        || pod.getMetadata().getUid() == null) continue;
                try {
                    var events = client.v1().events().inNamespace(cluster.getNamespaceName())
                            .withField("involvedObject.uid", pod.getMetadata().getUid()).list();
                    String eventProblem = mountFailure(events == null ? List.of() : events.getItems());
                    if (eventProblem != null) return eventProblem;
                } catch (Exception ignored) { /* Events permission is optional. */ }
            }
        } catch (Exception ignored) { /* Fall back to Deployment conditions. */ }
        if (deployment.getStatus() != null) {
            for (var condition : deployment.getStatus().getConditions()) {
                if (("ReplicaFailure".equals(condition.getType()) && "True".equals(condition.getStatus()))
                        || ("Progressing".equals(condition.getType()) && "False".equals(condition.getStatus()))) {
                    return condition.getReason() + ": " + condition.getMessage();
                }
            }
        }
        return null;
    }

    static String mountFailure(List<Event> events) {
        return events.stream().filter(event -> "Warning".equals(event.getType())
                        && List.of("FailedMount", "FailedAttachVolume", "FailedMapVolume").contains(event.getReason()))
                .max(java.util.Comparator.comparing(event -> event.getLastTimestamp() != null ? event.getLastTimestamp()
                        : event.getMetadata() != null && event.getMetadata().getCreationTimestamp() != null
                        ? event.getMetadata().getCreationTimestamp() : ""))
                .map(event -> event.getReason() + ": " + event.getMessage()).orElse(null);
    }

    static String podStartupProblem(Pod pod) {
        if (pod.getStatus() == null) return null;
        for (var condition : pod.getStatus().getConditions()) {
            if ("PodScheduled".equals(condition.getType()) && "False".equals(condition.getStatus())) {
                return condition.getReason() + ": " + condition.getMessage();
            }
        }
        List<ContainerStatus> statuses = new ArrayList<>(pod.getStatus().getInitContainerStatuses());
        statuses.addAll(pod.getStatus().getContainerStatuses());
        for (var status : statuses) {
            if (status.getState() == null) continue;
            var waiting = status.getState().getWaiting();
            if (waiting != null && !"ContainerCreating".equals(waiting.getReason())
                    && !"PodInitializing".equals(waiting.getReason())) {
                return status.getName() + ": " + waiting.getReason() + " "
                        + (waiting.getMessage() == null ? "" : waiting.getMessage());
            }
            var terminated = status.getState().getTerminated();
            if (terminated != null && terminated.getExitCode() != null && terminated.getExitCode() != 0) {
                return status.getName() + ": " + terminated.getReason() + " (exit " + terminated.getExitCode() + ")";
            }
        }
        return null;
    }

    static Deployment deployment(FlinkCluster cluster, GenericKubernetesResource owner) {
        var resources = com.rayflow.server.service.GatewayResourcePolicy.resolve(cluster);
        Pod template = cluster.getPodTemplate() == null || cluster.getPodTemplate().isBlank()
                ? new PodBuilder().withNewSpec().endSpec().build()
                : Serialization.unmarshal(cluster.getPodTemplate(), Pod.class);
        if (template.getSpec() == null) template.setSpec(new PodSpec());
        PodSpec pod = template.getSpec();
        // Inherit scheduling, volumes, init containers and the main container's env/mounts.
        // Other workload sidecars and main-container startup/probes do not belong to Gateway.
        Container main = pod.getContainers().stream().filter(c -> "flink-main-container".equals(c.getName())).findFirst().orElse(new Container());
        List<Volume> volumes = new ArrayList<>(pod.getVolumes());
        volumes.removeIf(v -> "flink-config-volume".equals(v.getName()));
        volumes.add(new VolumeBuilder().withName("flink-config-volume").withNewConfigMap()
                .withName("flink-config-" + K8sSessionRuntimeService.deploymentName(cluster)).endConfigMap().build());
        List<VolumeMount> mounts = new ArrayList<>(main.getVolumeMounts());
        mounts.removeIf(v -> "flink-config-volume".equals(v.getName()) || "/opt/flink/conf".equals(v.getMountPath()));
        mounts.add(new VolumeMountBuilder().withName("flink-config-volume").withMountPath("/opt/flink/conf").withReadOnly(true).build());
        String restHost = K8sSessionRuntimeService.deploymentName(cluster) + "-rest." + cluster.getNamespaceName() + ".svc";
        List<EnvVar> env = new ArrayList<>(main.getEnv());
        env.removeIf(v -> "FLINK_CONF_DIR".equals(v.getName()) || "FLINK_ENV_JAVA_OPTS_SQL_GATEWAY".equals(v.getName()));
        env.add(new EnvVarBuilder().withName("FLINK_CONF_DIR").withValue("/opt/flink/conf").build());
        env.add(new EnvVarBuilder().withName("FLINK_ENV_JAVA_OPTS_SQL_GATEWAY")
                .withValue("-Xms" + Math.min(128, resources.heapMiB()) + "m -Xmx" + resources.heapMiB() + "m").build());
        Container gateway = new ContainerBuilder().withName("sql-gateway").withImage(cluster.getImage())
                .withImagePullPolicy(cluster.getImagePullPolicy()).withEnv(env).withEnvFrom(main.getEnvFrom())
                .withSecurityContext(main.getSecurityContext()).withVolumeMounts(mounts)
                .withCommand("/opt/flink/bin/sql-gateway.sh")
                .withArgs("start-foreground", "-Dexecution.target=remote", "-Drest.address=" + restHost,
                        "-Drest.port=8081", "-Dsql-gateway.endpoint.rest.address=0.0.0.0",
                        "-Dsql-gateway.endpoint.rest.bind-address=0.0.0.0", "-Dsql-gateway.endpoint.rest.port=8083")
                .addNewPort().withName("sql-gateway").withContainerPort(8083).endPort()
                .withNewResources().addToRequests("cpu", new Quantity(String.valueOf(resources.cpuRequest())))
                .addToRequests("memory", new Quantity(resources.memoryRequestMiB() + "Mi"))
                .addToLimits("cpu", new Quantity(String.valueOf(resources.cpuLimit())))
                .addToLimits("memory", new Quantity(resources.memoryLimitMiB() + "Mi")).endResources()
                .withNewReadinessProbe().withNewHttpGet().withPath("/v1/info").withPort(new IntOrString(8083)).endHttpGet()
                .withPeriodSeconds(5).withTimeoutSeconds(2).endReadinessProbe().build();
        pod.setContainers(List.of(gateway));
        pod.setVolumes(volumes);
        pod.setRestartPolicy("Always");
        pod.setServiceAccountName(cluster.getServiceAccount() == null || cluster.getServiceAccount().isBlank() ? "default" : cluster.getServiceAccount());
        return new DeploymentBuilder().withMetadata(metadata(cluster, owner))
                .withNewSpec().withReplicas(1).withNewSelector().withMatchLabels(labels(cluster, owner)).endSelector()
                .withNewTemplate().withNewMetadata().withLabels(labels(cluster, owner))
                .withAnnotations(template.getMetadata() == null ? null : template.getMetadata().getAnnotations()).endMetadata().withSpec(pod).endTemplate()
                .endSpec().build();
    }

    static Service service(FlinkCluster cluster, GenericKubernetesResource owner) {
        String type = switch (cluster.getServiceExposureType() == null ? "CLUSTER_IP" : cluster.getServiceExposureType()) {
            case "NODE_PORT" -> "NodePort";
            case "LOAD_BALANCER" -> "LoadBalancer";
            default -> "ClusterIP";
        };
        return new ServiceBuilder().withMetadata(metadata(cluster, owner)).withNewSpec().withType(type)
                .withSelector(labels(cluster, owner)).addNewPort().withName("sql-gateway").withPort(8083)
                .withTargetPort(new IntOrString(8083)).endPort().endSpec().build();
    }

    private static Map<String, String> labels(FlinkCluster cluster, GenericKubernetesResource owner) {
        return Map.of("app.kubernetes.io/managed-by", "rayflow", "rayflow.io/component", "sql-gateway",
                "rayflow.io/runtime-id", String.valueOf(cluster.getId()), "rayflow.io/tenant-id", String.valueOf(cluster.getTenantId()),
                "rayflow.io/session-uid", owner.getMetadata().getUid());
    }

    private static ObjectMeta metadata(FlinkCluster cluster, GenericKubernetesResource owner) {
        if (owner.getMetadata().getUid() == null) throw invalid("Session 资源 UID 尚未就绪，请重试启动");
        return new ObjectMetaBuilder().withName(name(cluster)).withNamespace(cluster.getNamespaceName()).withLabels(labels(cluster, owner))
                .addNewOwnerReference().withApiVersion("flink.apache.org/v1beta1").withKind("FlinkDeployment")
                .withName(owner.getMetadata().getName()).withUid(owner.getMetadata().getUid()).withController(true)
                .endOwnerReference().build();
    }

    private static BusinessException invalid(String message) { return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message); }
}
