package com.rayflow.server.service.submit;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import com.rayflow.server.service.ImageRegistryConfigService;
import com.rayflow.server.service.FlinkK8sMode;
import io.fabric8.kubernetes.api.model.ContainerState;
import io.fabric8.kubernetes.api.model.Pod;
import io.fabric8.kubernetes.api.model.Secret;
import io.fabric8.kubernetes.api.model.SecretBuilder;
import io.fabric8.kubernetes.api.model.ServicePort;
import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import io.fabric8.kubernetes.client.LocalPortForward;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Base64;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Stream;

@Slf4j
@Component
@RequiredArgsConstructor
public class K8sOperatorApplicationSubmitter {

    private static final String FLINK_DEPLOYMENT_API_VERSION = "flink.apache.org/v1beta1";
    private static final String FLINK_DEPLOYMENT_KIND = "FlinkDeployment";
    private static final String FLINK_DEPLOYMENT_CRD_NAME = "flinkdeployments.flink.apache.org";
    private static final String IMAGE_PULL_SECRET_NAME = "image-registry-secret";
    private final ObjectMapper objectMapper;
    private final ImageRegistryConfigService imageRegistryConfigService;
    private final KubernetesClientFactory kubernetesClientFactory;
    private final K8sFlinkDeploymentManifestBuilder manifestBuilder;
    private final K8sOperatorDiagnosticsService diagnosticsService;
    private final K8sOperatorPreflightService preflightService;

    public FlinkJobSubmissionResult submit(Job job, FlinkCluster cluster) {
        validate(job, cluster);
        String namespace = namespace(cluster);
        String deploymentName = K8sOperatorJobPolicy.deploymentName(job);

        try (KubernetesClient client = client(cluster)) {
            ensureFlinkDeploymentCrd(client);
            String imagePullSecretName = ensureImagePullSecret(client, namespace, job);
            String manifest = manifestBuilder.build(job, cluster, namespace, deploymentName, imagePullSecretName);
            client.load(new ByteArrayInputStream(manifest.getBytes(StandardCharsets.UTF_8)))
                    .inNamespace(namespace)
                    .createOrReplace();
            log.info("K8s Operator application submitted: jobId={}, deployment={}, namespace={}, image={}",
                    job.getId(), deploymentName, namespace, job.getApplicationImage());
            return FlinkJobSubmissionResult.running(deploymentName);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 提交失败: " + e.getMessage(), e);
        }
    }

    public void preflight(FlinkCluster cluster) {
        preflightService.preflight(cluster);
    }

    public OperatorStatus getStatus(FlinkCluster cluster, String deploymentName) {
        if (!StringUtils.hasText(deploymentName)) {
            return null;
        }
        try (KubernetesClient client = client(cluster)) {
            GenericKubernetesResource resource = client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withName(deploymentName)
                    .get();
            if (resource == null) {
                String error = "FlinkDeployment 已不存在，按人工取消处理: " + deploymentName;
                return new OperatorStatus("CANCELED", false, null, error,
                        operatorStatusSnapshot(deploymentName, null, null, null, error), null, List.of());
            }
            String jobState = stringValue(resource.get("status", "jobStatus", "state"));
            String runtimeJobId = stringValue(resource.get("status", "jobStatus", "jobId"));
            String lifecycleState = stringValue(resource.get("status", "lifecycleState"));
            String jobManagerDeploymentStatus = stringValue(resource.get("status", "jobManagerDeploymentStatus"));
            String error = firstText(
                    stringValue(resource.get("status", "error")),
                    stringValue(resource.get("status", "jobStatus", "error")),
                    stringValue(resource.get("status", "reconciliationStatus", "error"))
            );
            List<Pod> pods = listApplicationPods(client, namespace(cluster), deploymentName);
            JobManagerOom oom = pods.stream()
                    .filter(pod -> "jobmanager".equals(pod.getMetadata().getLabels().get("component")))
                    .flatMap(K8sOperatorApplicationSubmitter::jobManagerOoms)
                    .max(Comparator.comparing(JobManagerOom::finishedAt))
                    .orElse(null);
            List<PodRestart> restarts = pods.stream()
                    .flatMap(K8sOperatorApplicationSubmitter::podRestarts)
                    .sorted(Comparator.comparing(PodRestart::finishedAt))
                    .toList();
            return new OperatorStatus(
                    K8sOperatorJobPolicy.mapStatus(jobState, lifecycleState, jobManagerDeploymentStatus, error),
                    JobStatus.isRestartingRuntimeState(jobState),
                    runtimeJobId,
                    error,
                    operatorStatusSnapshot(deploymentName, jobState, lifecycleState, jobManagerDeploymentStatus, error),
                    oom, restarts);
        } catch (Exception e) {
            log.warn("Failed to read FlinkDeployment status: deployment={}, error={}", deploymentName, e.getMessage());
            return null;
        }
    }

    private List<Pod> listApplicationPods(KubernetesClient client, String namespace, String deploymentName) {
        try {
            return client.pods().inNamespace(namespace)
                    .withLabel("app", deploymentName)
                    .list().getItems();
        } catch (Exception e) {
            log.debug("Failed to read application Pod status: deployment={}, error={}", deploymentName, e.getMessage());
            return List.of();
        }
    }

    static Stream<PodRestart> podRestarts(Pod pod) {
        String component = pod.getMetadata().getLabels().get("component");
        if (!("jobmanager".equals(component) || "taskmanager".equals(component))
                || pod.getStatus() == null || pod.getStatus().getContainerStatuses() == null) {
            return Stream.empty();
        }
        return pod.getStatus().getContainerStatuses().stream()
                .filter(container -> "flink-main-container".equals(container.getName())
                        && container.getRestartCount() != null && container.getRestartCount() > 0
                        && container.getLastState() != null && container.getLastState().getTerminated() != null)
                .flatMap(container -> {
                    var termination = container.getLastState().getTerminated();
                    Instant finishedAt = parseTerminationTime(termination.getFinishedAt());
                    if (finishedAt == null || ("jobmanager".equals(component) && "OOMKilled".equals(termination.getReason()))) {
                        return Stream.empty();
                    }
                    return Stream.of(new PodRestart(pod.getMetadata().getName(), component, container.getRestartCount(),
                            termination.getReason(), finishedAt));
                });
    }

    static Stream<JobManagerOom> jobManagerOoms(Pod pod) {
        if (pod.getStatus() == null || pod.getStatus().getContainerStatuses() == null) {
            return Stream.empty();
        }
        return pod.getStatus().getContainerStatuses().stream()
                .filter(container -> "flink-main-container".equals(container.getName()))
                .flatMap(container -> Stream.of(container.getState(), container.getLastState()))
                .filter(Objects::nonNull)
                .map(ContainerState::getTerminated)
                .filter(termination -> termination != null && "OOMKilled".equals(termination.getReason()))
                .map(termination -> parseTerminationTime(termination.getFinishedAt()))
                .filter(Objects::nonNull)
                .map(time -> new JobManagerOom(pod.getMetadata().getName(), time));
    }

    private static Instant parseTerminationTime(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        try {
            return Instant.parse(value);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    public String getRuntimeJobId(FlinkCluster cluster, String deploymentName) {
        if (!StringUtils.hasText(deploymentName)) {
            return null;
        }
        try (KubernetesClient client = client(cluster)) {
            GenericKubernetesResource resource = client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withName(deploymentName)
                    .get();
            if (resource == null) {
                return null;
            }
            return stringValue(resource.get("status", "jobStatus", "jobId"));
        } catch (Exception e) {
            log.warn("Failed to read FlinkDeployment runtime job id: deployment={}, error={}",
                    deploymentName, e.getMessage());
            return null;
        }
    }

    public OperatorDeployment findActiveDeploymentForJob(FlinkCluster cluster, Long jobId) {
        if (jobId == null) {
            return null;
        }
        try (KubernetesClient client = client(cluster)) {
            List<GenericKubernetesResource> deployments = client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withLabel("rayflow.io/job-id", String.valueOf(jobId))
                    .list()
                    .getItems();
            if (deployments.isEmpty()) {
                deployments = client.genericKubernetesResources(flinkDeploymentContext())
                        .inNamespace(namespace(cluster))
                        .list()
                        .getItems()
                        .stream()
                        .filter(resource -> resource.getMetadata() != null
                                && K8sOperatorJobPolicy.deploymentNameBelongsToJob(resource.getMetadata().getName(), jobId))
                        .toList();
            }
            return deployments.stream()
                    .map(this::toOperatorDeployment)
                    .filter(Objects::nonNull)
                    .filter(deployment -> StringUtils.hasText(deployment.name()))
                    .filter(deployment -> !JobStatus.isTerminal(deployment.status()))
                    .sorted((left, right) -> right.name().compareTo(left.name()))
                    .findFirst()
                    .orElse(null);
        } catch (Exception e) {
            log.warn("Failed to find active FlinkDeployment for jobId={}: {}", jobId, e.getMessage());
            return null;
        }
    }

    public void cancel(FlinkCluster cluster, String deploymentName) {
        if (!StringUtils.hasText(deploymentName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "FlinkDeployment 名称为空，无法取消");
        }
        try (KubernetesClient client = client(cluster)) {
            client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withName(deploymentName)
                    .delete();
            client.genericKubernetesResources(flinkStateSnapshotContext())
                    .inNamespace(namespace(cluster))
                    .withLabel("job-reference.name", deploymentName)
                    .delete();
            deleteFlinkWorkloadResources(client, namespace(cluster), deploymentName);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "清理 FlinkDeployment 及其从属资源失败: " + e.getMessage(), e);
        }
    }

    public void cleanupForRestart(FlinkCluster cluster, String deploymentName) {
        if (!StringUtils.hasText(deploymentName)) return;
        try (KubernetesClient client = client(cluster)) {
            client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withName(deploymentName)
                    .delete();
            deleteFlinkWorkloadResources(client, namespace(cluster), deploymentName);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "清理旧 FlinkDeployment 失败: " + e.getMessage(), e);
        }
    }

    private void deleteFlinkWorkloadResources(
            KubernetesClient client,
            String namespace,
            String deploymentName) {
        // 某些 Operator/集群组合在删除 FlinkDeployment 后不会级联删除从属资源。
        // 使用 Flink 原生 app 标签做精确兜底，避免 JobManager Deployment/Pod/Service 泄漏。
        client.apps().deployments().inNamespace(namespace).withLabel("app", deploymentName).delete();
        client.services().inNamespace(namespace).withLabel("app", deploymentName).delete();
        client.pods().inNamespace(namespace).withLabel("app", deploymentName).delete();
        client.configMaps().inNamespace(namespace).withLabel("app", deploymentName).delete();
    }

    private OperatorDeployment toOperatorDeployment(GenericKubernetesResource resource) {
        if (resource == null || resource.getMetadata() == null) {
            return null;
        }
        String deploymentName = resource.getMetadata().getName();
        String jobState = stringValue(resource.get("status", "jobStatus", "state"));
        String runtimeJobId = stringValue(resource.get("status", "jobStatus", "jobId"));
        String lifecycleState = stringValue(resource.get("status", "lifecycleState"));
        String jobManagerDeploymentStatus = stringValue(resource.get("status", "jobManagerDeploymentStatus"));
        String error = firstText(
                stringValue(resource.get("status", "error")),
                stringValue(resource.get("status", "jobStatus", "error")),
                stringValue(resource.get("status", "reconciliationStatus", "error"))
        );
        String status = K8sOperatorJobPolicy.mapStatus(jobState, lifecycleState, jobManagerDeploymentStatus, error);
        return new OperatorDeployment(
                deploymentName,
                runtimeJobId,
                status,
                error,
                operatorStatusSnapshot(deploymentName, jobState, lifecycleState, jobManagerDeploymentStatus, error));
    }

    public RestPortForward openRestPortForward(FlinkCluster cluster, String deploymentName) {
        if (!StringUtils.hasText(deploymentName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "FlinkDeployment 名称为空");
        }
        KubernetesClient client = client(cluster);
        try {
            String namespace = namespace(cluster);
            String serviceName = deploymentName + "-rest";
            var service = client.services().inNamespace(namespace).withName(serviceName).get();
            if (service == null || service.getSpec() == null) {
                throw new BusinessException(410, "Flink UI 资源已回收或尚未就绪");
            }
            int restPort = service.getSpec().getPorts().stream()
                    .filter(port -> "rest".equalsIgnoreCase(port.getName()))
                    .map(ServicePort::getPort)
                    .filter(Objects::nonNull)
                    .findFirst()
                    .orElse(8081);
            LocalPortForward forward = client.services()
                    .inNamespace(namespace)
                    .withName(serviceName)
                    .portForward(restPort);
            if (!forward.isAlive()) {
                forward.close();
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "无法连接 Flink REST Service: " + serviceName);
            }
            return new RestPortForward(client, forward);
        } catch (BusinessException e) {
            client.close();
            throw e;
        } catch (Exception e) {
            client.close();
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "连接 Flink REST Service 失败: " + e.getMessage(), e);
        }
    }

    public static final class RestPortForward implements AutoCloseable {
        private final KubernetesClient client;
        private final LocalPortForward portForward;

        private RestPortForward(KubernetesClient client, LocalPortForward portForward) {
            this.client = client;
            this.portForward = portForward;
        }

        public String baseUrl() {
            // Fabric8 可能返回 IPv6 未指定监听地址（0:0:...:0），它不能直接作为 HTTP 目标地址。
            // 端口转发始终由当前 RayFlow 进程本机访问。
            return "http://localhost:" + portForward.getLocalPort();
        }

        @Override
        public void close() {
            try {
                portForward.close();
            } catch (Exception e) {
                log.debug("Failed to close Flink REST port-forward", e);
            } finally {
                client.close();
            }
        }
    }

    public void deleteAllForJob(FlinkCluster cluster, Long jobId) {
        if (jobId == null) {
            return;
        }
        try (KubernetesClient client = client(cluster)) {
            List<GenericKubernetesResource> deployments = client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withLabel("rayflow.io/job-id", String.valueOf(jobId))
                    .list()
                    .getItems();
            java.util.Set<String> deploymentNames = deployments.stream()
                    .map(GenericKubernetesResource::getMetadata)
                    .filter(Objects::nonNull)
                    .map(metadata -> metadata.getName())
                    .filter(StringUtils::hasText)
                    .collect(java.util.stream.Collectors.toSet());

            List<GenericKubernetesResource> snapshots = client.genericKubernetesResources(flinkStateSnapshotContext())
                    .inNamespace(namespace(cluster))
                    .list()
                    .getItems();
            for (GenericKubernetesResource snapshot : snapshots) {
                String deploymentName = snapshot.getMetadata() == null || snapshot.getMetadata().getLabels() == null
                        ? null
                        : snapshot.getMetadata().getLabels().get("job-reference.name");
                if ((deploymentNames.contains(deploymentName) || K8sOperatorJobPolicy.deploymentNameBelongsToJob(deploymentName, jobId))
                        && snapshot.getMetadata() != null
                        && StringUtils.hasText(snapshot.getMetadata().getName())) {
                    client.genericKubernetesResources(flinkStateSnapshotContext())
                            .inNamespace(namespace(cluster))
                            .withName(snapshot.getMetadata().getName())
                            .delete();
                }
            }
            client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withLabel("rayflow.io/job-id", String.valueOf(jobId))
                    .delete();
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "清理 K8s Application 资源失败: " + e.getMessage(), e);
        }
    }

    public FlinkK8sDiagnosticsResponse diagnose(FlinkCluster cluster, String deploymentName, Long jobId) {
        return diagnosticsService.diagnose(cluster, deploymentName, jobId);
    }

    private void validate(Job job, FlinkCluster cluster) {
        if (!FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 作业必须选择 Kubernetes Application 运行时");
        }
        if (!StringUtils.hasText(job.getApplicationImage())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 作业镜像为空，请先发布并等待镜像构建完成");
        }
        if (!StringUtils.hasText(job.getJarUri())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application JAR URI 为空，请先发布版本");
        }
        if (!StringUtils.hasText(job.getMainClass())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 主类为空，请先发布版本");
        }
    }

    private String ensureImagePullSecret(KubernetesClient client, String namespace, Job job) {
        ImageRegistryConfigService.RegistryCredential registry =
                imageRegistryConfigService.requireEnabledCredential(job.getTenantId());
        if (!job.getApplicationImage().trim().startsWith(registry.registryAuthority() + "/")) {
            return null;
        }

        String dockerConfigJson = buildDockerConfigJson(registry);
        Secret secret = new SecretBuilder()
                .withNewMetadata()
                .withName(IMAGE_PULL_SECRET_NAME)
                .withNamespace(namespace)
                .endMetadata()
                .withType("kubernetes.io/dockerconfigjson")
                .addToStringData(".dockerconfigjson", dockerConfigJson)
                .build();
        client.secrets()
                .inNamespace(namespace)
                .resource(secret)
                .createOrReplace();
        return IMAGE_PULL_SECRET_NAME;
    }

    private String buildDockerConfigJson(ImageRegistryConfigService.RegistryCredential registry) {
        String username = registry.username();
        String password = registry.password();
        String auth = Base64.getEncoder().encodeToString((username + ":" + password).getBytes(StandardCharsets.UTF_8));
        return """
                {"auths":{"%s":{"username":"%s","password":"%s","auth":"%s"}}}
                """.formatted(
                escapeJson(registry.registryAuthority()),
                escapeJson(username),
                escapeJson(password),
                auth
        ).trim();
    }

    private KubernetesClient client(FlinkCluster cluster) {
        return kubernetesClientFactory.create(cluster, namespace(cluster));
    }

    private void ensureFlinkDeploymentCrd(KubernetesClient client) {
        if (client.apiextensions().v1().customResourceDefinitions().withName(FLINK_DEPLOYMENT_CRD_NAME).get() == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "目标集群未安装 Flink Kubernetes Operator CRD: " + FLINK_DEPLOYMENT_CRD_NAME);
        }
    }

    private ResourceDefinitionContext flinkDeploymentContext() {
        return new ResourceDefinitionContext.Builder()
                .withGroup("flink.apache.org")
                .withVersion("v1beta1")
                .withKind(FLINK_DEPLOYMENT_KIND)
                .withPlural("flinkdeployments")
                .withNamespaced(true)
                .build();
    }

    private ResourceDefinitionContext flinkStateSnapshotContext() {
        return new ResourceDefinitionContext.Builder()
                .withGroup("flink.apache.org")
                .withVersion("v1beta1")
                .withKind("FlinkStateSnapshot")
                .withPlural("flinkstatesnapshots")
                .withNamespaced(true)
                .build();
    }

    private String namespace(FlinkCluster cluster) {
        return StringUtils.hasText(cluster.getNamespaceName()) ? cluster.getNamespaceName().trim() : "default";
    }

    private static String escapeJson(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private String operatorStatusSnapshot(
            String deploymentName,
            String jobState,
            String lifecycleState,
            String jobManagerDeploymentStatus,
            String error) {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("deploymentName", deploymentName);
        snapshot.put("jobState", jobState);
        snapshot.put("lifecycleState", lifecycleState);
        snapshot.put("jobManagerDeploymentStatus", jobManagerDeploymentStatus);
        snapshot.put("error", error);
        try {
            return objectMapper.writeValueAsString(snapshot);
        } catch (Exception e) {
            log.warn("Failed to serialize operator status snapshot: deployment={}, error={}",
                    deploymentName, e.getMessage());
            return null;
        }
    }

    private static String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static String firstText(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value;
            }
        }
        return null;
    }

    public record OperatorStatus(
            String status, boolean restarting, String runtimeJobId, String errorLog, String statusSnapshot,
            JobManagerOom jobManagerOom, List<PodRestart> podRestarts) {}

    public record JobManagerOom(String podName, Instant finishedAt) {}

    public record PodRestart(String podName, String component, int restartCount, String reason, Instant finishedAt) {}

    public record OperatorDeployment(String name, String runtimeJobId, String status, String errorLog, String statusSnapshot) {}
}
