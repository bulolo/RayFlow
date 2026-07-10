package com.rayflow.server.service.submit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import com.rayflow.server.service.ImageRegistryConfigService;
import com.rayflow.server.service.FlinkK8sMode;
import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import io.fabric8.kubernetes.api.model.ContainerStatus;
import io.fabric8.kubernetes.api.model.Pod;
import io.fabric8.kubernetes.api.model.Secret;
import io.fabric8.kubernetes.api.model.SecretBuilder;
import io.fabric8.kubernetes.api.model.ServicePort;
import io.fabric8.kubernetes.client.LocalPortForward;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext;
import io.fabric8.kubernetes.client.utils.Serialization;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;

@Slf4j
@Component
@RequiredArgsConstructor
public class K8sOperatorApplicationSubmitter {

    private static final String FLINK_DEPLOYMENT_API_VERSION = "flink.apache.org/v1beta1";
    private static final String FLINK_DEPLOYMENT_KIND = "FlinkDeployment";
    private static final String FLINK_DEPLOYMENT_CRD_NAME = "flinkdeployments.flink.apache.org";
    private static final String IMAGE_PULL_SECRET_NAME = "image-registry-secret";
    private static final Pattern INVALID_NAME_CHARS = Pattern.compile("[^a-z0-9-]+");

    private final ObjectMapper objectMapper;
    private final ImageRegistryConfigService imageRegistryConfigService;
    private final KubernetesClientFactory kubernetesClientFactory;
    private final K8sFlinkDeploymentManifestBuilder manifestBuilder;

    public String submit(FlinkJob job, FlinkCluster cluster) {
        validate(job, cluster);
        String namespace = namespace(cluster);
        String deploymentName = deploymentName(job);

        try (KubernetesClient client = client(cluster)) {
            ensureFlinkDeploymentCrd(client);
            String imagePullSecretName = ensureImagePullSecret(client, namespace, job);
            String manifest = manifestBuilder.build(job, cluster, namespace, deploymentName, imagePullSecretName);
            client.load(new ByteArrayInputStream(manifest.getBytes(StandardCharsets.UTF_8)))
                    .inNamespace(namespace)
                    .createOrReplace();
            log.info("K8s Operator application submitted: jobId={}, deployment={}, namespace={}, image={}",
                    job.getId(), deploymentName, namespace, job.getApplicationImage());
            return deploymentName;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 提交失败: " + e.getMessage(), e);
        }
    }

    public void preflight(FlinkCluster cluster) {
        String namespace = namespace(cluster);
        try (KubernetesClient client = client(cluster)) {
            if (client.namespaces().withName(namespace).get() == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kubernetes Namespace 不存在: " + namespace);
            }
            ensureFlinkDeploymentCrd(client);
            String flinkVersion = operatorFlinkVersion(cluster);
            JsonNode crd = objectMapper.valueToTree(client.apiextensions().v1()
                    .customResourceDefinitions()
                    .withName(FLINK_DEPLOYMENT_CRD_NAME)
                    .get());
            Boolean versionSupported = schemaSupportsFlinkVersion(crd, flinkVersion);
            if (Boolean.FALSE.equals(versionSupported)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "当前 Flink Operator CRD 不支持 " + flinkVersion + "，请升级 Operator");
            }
            String serviceAccount = StringUtils.hasText(cluster.getServiceAccount())
                    ? cluster.getServiceAccount().trim()
                    : "default";
            if (client.serviceAccounts().inNamespace(namespace).withName(serviceAccount).get() == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kubernetes ServiceAccount 不存在: " + serviceAccount);
            }
            client.genericKubernetesResources(flinkDeploymentContext()).inNamespace(namespace).list();
            client.pods().inNamespace(namespace).list();
            client.secrets().inNamespace(namespace).list();
            client.genericKubernetesResources(eventContext()).inNamespace(namespace).list();
            log.info("Kubernetes preflight OK: namespace={}, serviceAccount={}", namespace, serviceAccount);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kubernetes 预检失败: " + e.getMessage(), e);
        }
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
                return new OperatorStatus("CANCELED", error,
                        operatorStatusSnapshot(deploymentName, null, null, null, error));
            }
            String jobState = stringValue(resource.get("status", "jobStatus", "state"));
            String lifecycleState = stringValue(resource.get("status", "lifecycleState"));
            String jobManagerDeploymentStatus = stringValue(resource.get("status", "jobManagerDeploymentStatus"));
            String error = firstText(
                    stringValue(resource.get("status", "error")),
                    stringValue(resource.get("status", "jobStatus", "error")),
                    stringValue(resource.get("status", "reconciliationStatus", "error"))
            );
            return new OperatorStatus(
                    mapStatus(jobState, lifecycleState, jobManagerDeploymentStatus, error),
                    error,
                    operatorStatusSnapshot(deploymentName, jobState, lifecycleState, jobManagerDeploymentStatus, error));
        } catch (Exception e) {
            log.warn("Failed to read FlinkDeployment status: deployment={}, error={}", deploymentName, e.getMessage());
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
                if ((deploymentNames.contains(deploymentName) || deploymentNameBelongsToJob(deploymentName, jobId))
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

    static boolean deploymentNameBelongsToJob(String deploymentName, Long jobId) {
        return StringUtils.hasText(deploymentName)
                && jobId != null
                && Pattern.compile(".*-j" + Pattern.quote(String.valueOf(jobId)) + "(?:-e\\d+)?$")
                        .matcher(deploymentName)
                        .matches();
    }

    @SuppressWarnings("unchecked")
    public OperatorSavepointTrigger triggerSavepoint(
            FlinkCluster cluster,
            String deploymentName,
            boolean cancelJob) {
        if (!StringUtils.hasText(deploymentName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "FlinkDeployment 名称为空，无法触发 Savepoint");
        }
        long nonce = System.currentTimeMillis();
        try (KubernetesClient client = client(cluster)) {
            GenericKubernetesResource resource = client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withName(deploymentName)
                    .get();
            if (resource == null) {
                throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "FlinkDeployment 不存在: " + deploymentName);
            }
            Object specValue = resource.get("spec");
            Map<String, Object> spec = specValue instanceof Map<?, ?> map
                    ? new LinkedHashMap<>((Map<String, Object>) map)
                    : new LinkedHashMap<>();
            Object jobValue = spec.get("job");
            Map<String, Object> jobSpec = jobValue instanceof Map<?, ?> map
                    ? new LinkedHashMap<>((Map<String, Object>) map)
                    : new LinkedHashMap<>();
            if (cancelJob) {
                jobSpec.put("state", "suspended");
                jobSpec.put("upgradeMode", "savepoint");
            } else {
                jobSpec.put("savepointTriggerNonce", nonce);
            }
            spec.put("job", jobSpec);
            resource.setAdditionalProperty("spec", spec);
            client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .resource(resource)
                    .update();
            return new OperatorSavepointTrigger(String.valueOf(nonce), cancelJob ? "SUSPENDING" : "TRIGGERED");
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application Savepoint 触发失败: " + e.getMessage(), e);
        }
    }

    public OperatorSavepointStatus getLatestSavepoint(FlinkCluster cluster, String deploymentName) {
        if (!StringUtils.hasText(deploymentName)) {
            return null;
        }
        try (KubernetesClient client = client(cluster)) {
            GenericKubernetesResource stateSnapshot = client.genericKubernetesResources(flinkStateSnapshotContext())
                    .inNamespace(namespace(cluster))
                    .withLabel("job-reference.name", deploymentName)
                    .list()
                    .getItems()
                    .stream()
                    .filter(snapshot -> "SAVEPOINT".equalsIgnoreCase(
                            snapshot.getMetadata() == null || snapshot.getMetadata().getLabels() == null
                                    ? null
                                    : snapshot.getMetadata().getLabels().get("snapshot.type")))
                    .max(java.util.Comparator.comparing(snapshot -> Objects.toString(
                            snapshot.getMetadata() == null ? null : snapshot.getMetadata().getCreationTimestamp(), "")))
                    .orElse(null);
            OperatorSavepointStatus snapshotStatus = savepointStatusFromStateSnapshot(stateSnapshot);
            if (snapshotStatus != null) {
                return snapshotStatus;
            }

            GenericKubernetesResource resource = client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace(cluster))
                    .withName(deploymentName)
                    .get();
            if (resource == null) {
                return null;
            }
            String location = stringValue(resource.get("status", "jobStatus", "savepointInfo", "lastSavepoint", "location"));
            String nonce = stringValue(resource.get("status", "jobStatus", "savepointInfo", "lastSavepoint", "triggerNonce"));
            String triggerId = stringValue(resource.get("status", "jobStatus", "savepointInfo", "triggerId"));
            String status = StringUtils.hasText(location)
                    ? "COMPLETED"
                    : StringUtils.hasText(triggerId) ? "TRIGGERING" : "PENDING";
            return new OperatorSavepointStatus(nonce, location, status);
        } catch (Exception e) {
            log.warn("Failed to read Operator savepoint status: deployment={}, error={}", deploymentName, e.getMessage());
            return null;
        }
    }

    static OperatorSavepointStatus savepointStatusFromStateSnapshot(GenericKubernetesResource snapshot) {
        if (snapshot == null) {
            return null;
        }
        String state = stringValue(snapshot.get("status", "state"));
        String location = stringValue(snapshot.get("status", "path"));
        String triggerId = stringValue(snapshot.get("status", "triggerId"));
        if (!StringUtils.hasText(state) && !StringUtils.hasText(location) && !StringUtils.hasText(triggerId)) {
            return null;
        }
        String normalizedStatus = StringUtils.hasText(state) ? state.trim().toUpperCase(Locale.ROOT) : "PENDING";
        return new OperatorSavepointStatus(null, location, normalizedStatus);
    }

    public FlinkK8sDiagnosticsResponse diagnose(FlinkCluster cluster, String deploymentName, Long jobId) {
        if (!StringUtils.hasText(deploymentName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "FlinkDeployment 名称为空，无法诊断");
        }
        String namespace = namespace(cluster);
        try (KubernetesClient client = client(cluster)) {
            GenericKubernetesResource resource = client.genericKubernetesResources(flinkDeploymentContext())
                    .inNamespace(namespace)
                    .withName(deploymentName)
                    .get();
            if (resource == null) {
                return FlinkK8sDiagnosticsResponse.builder()
                        .available(false)
                        .namespaceName(namespace)
                        .deploymentName(deploymentName)
                        .message("FlinkDeployment 不存在，可能已被人工删除或取消")
                        .pods(listRelatedPods(client, namespace, deploymentName, jobId))
                        .events(listRelatedEvents(client, namespace, deploymentName, jobId, List.of()))
                        .build();
            }

            List<FlinkK8sDiagnosticsResponse.PodStatus> pods = listRelatedPods(client, namespace, deploymentName, jobId);
            return FlinkK8sDiagnosticsResponse.builder()
                    .available(true)
                    .namespaceName(namespace)
                    .deploymentName(deploymentName)
                    .operatorStatus(mapStatus(
                            stringValue(resource.get("status", "jobStatus", "state")),
                            stringValue(resource.get("status", "lifecycleState")),
                            stringValue(resource.get("status", "jobManagerDeploymentStatus")),
                            firstText(
                                    stringValue(resource.get("status", "error")),
                                    stringValue(resource.get("status", "jobStatus", "error")),
                                    stringValue(resource.get("status", "reconciliationStatus", "error"))
                            )
                    ))
                    .jobState(stringValue(resource.get("status", "jobStatus", "state")))
                    .lifecycleState(stringValue(resource.get("status", "lifecycleState")))
                    .jobManagerDeploymentStatus(stringValue(resource.get("status", "jobManagerDeploymentStatus")))
                    .error(firstText(
                            stringValue(resource.get("status", "error")),
                            stringValue(resource.get("status", "jobStatus", "error")),
                            stringValue(resource.get("status", "reconciliationStatus", "error"))
                    ))
                    .image(stringValue(resource.get("spec", "image")))
                    .jarUri(stringValue(resource.get("spec", "job", "jarURI")))
                    .entryClass(stringValue(resource.get("spec", "job", "entryClass")))
                    .parallelism(intValue(resource.get("spec", "job", "parallelism")))
                    .upgradeMode(stringValue(resource.get("spec", "job", "upgradeMode")))
                    .jobManagerMemory(stringValue(resource.get("spec", "jobManager", "resource", "memory")))
                    .jobManagerCpu(stringValue(resource.get("spec", "jobManager", "resource", "cpu")))
                    .taskManagerMemory(stringValue(resource.get("spec", "taskManager", "resource", "memory")))
                    .taskManagerCpu(stringValue(resource.get("spec", "taskManager", "resource", "cpu")))
                    .taskSlots(stringValue(resource.get("spec", "flinkConfiguration", "taskmanager.numberOfTaskSlots")))
                    .pods(pods)
                    .events(listRelatedEvents(client, namespace, deploymentName, jobId, pods))
                    .jobManagerLog(readJobManagerLog(client, namespace, pods))
                    .manifest(toYaml(resource))
                    .build();
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取 K8s Application 诊断失败: " + e.getMessage(), e);
        }
    }

    private void validate(FlinkJob job, FlinkCluster cluster) {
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

    private String ensureImagePullSecret(KubernetesClient client, String namespace, FlinkJob job) {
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

    private ResourceDefinitionContext eventContext() {
        return new ResourceDefinitionContext.Builder()
                .withGroup("")
                .withVersion("v1")
                .withKind("Event")
                .withPlural("events")
                .withNamespaced(true)
                .build();
    }

    private List<FlinkK8sDiagnosticsResponse.PodStatus> listRelatedPods(
            KubernetesClient client,
            String namespace,
            String deploymentName,
            Long jobId) {
        try {
            return client.pods()
                    .inNamespace(namespace)
                    .list()
                    .getItems()
                    .stream()
                    .filter(pod -> isRelatedPod(pod, deploymentName, jobId))
                    .map(this::toPodStatus)
                    .toList();
        } catch (Exception e) {
            log.warn("Failed to list K8s pods for deployment={}: {}", deploymentName, e.getMessage());
            return List.of();
        }
    }

    private boolean isRelatedPod(Pod pod, String deploymentName, Long jobId) {
        if (pod == null || pod.getMetadata() == null) {
            return false;
        }
        String name = pod.getMetadata().getName();
        if (StringUtils.hasText(name) && name.contains(deploymentName)) {
            return true;
        }
        Map<String, String> labels = pod.getMetadata().getLabels();
        if (labels == null || labels.isEmpty()) {
            return false;
        }
        if (jobId != null && String.valueOf(jobId).equals(labels.get("rayflow.io/job-id"))) {
            return true;
        }
        return labels.values().stream().filter(Objects::nonNull).anyMatch(value -> value.contains(deploymentName));
    }

    private FlinkK8sDiagnosticsResponse.PodStatus toPodStatus(Pod pod) {
        List<ContainerStatus> containerStatuses = pod.getStatus() == null ? List.of() : pod.getStatus().getContainerStatuses();
        boolean ready = containerStatuses != null && !containerStatuses.isEmpty()
                && containerStatuses.stream().allMatch(status -> Boolean.TRUE.equals(status.getReady()));
        int restartCount = containerStatuses == null ? 0 : containerStatuses.stream()
                .map(ContainerStatus::getRestartCount)
                .filter(Objects::nonNull)
                .mapToInt(Integer::intValue)
                .sum();
        String reason = pod.getStatus() == null ? null : pod.getStatus().getReason();
        String message = pod.getStatus() == null ? null : pod.getStatus().getMessage();
        if (!StringUtils.hasText(reason) && containerStatuses != null) {
            reason = containerStatuses.stream()
                    .map(this::containerWaitingReason)
                    .filter(StringUtils::hasText)
                    .findFirst()
                    .orElse(null);
        }
        if (!StringUtils.hasText(message) && containerStatuses != null) {
            message = containerStatuses.stream()
                    .map(this::containerWaitingMessage)
                    .filter(StringUtils::hasText)
                    .findFirst()
                    .orElse(null);
        }
        return FlinkK8sDiagnosticsResponse.PodStatus.builder()
                .name(pod.getMetadata().getName())
                .phase(pod.getStatus() == null ? null : pod.getStatus().getPhase())
                .ready(ready)
                .restartCount(restartCount)
                .reason(reason)
                .message(message)
                .nodeName(pod.getSpec() == null ? null : pod.getSpec().getNodeName())
                .startTime(pod.getStatus() == null ? null : pod.getStatus().getStartTime())
                .build();
    }

    private String containerWaitingReason(ContainerStatus status) {
        return status != null
                && status.getState() != null
                && status.getState().getWaiting() != null
                ? status.getState().getWaiting().getReason()
                : null;
    }

    private String containerWaitingMessage(ContainerStatus status) {
        return status != null
                && status.getState() != null
                && status.getState().getWaiting() != null
                ? status.getState().getWaiting().getMessage()
                : null;
    }

    private List<FlinkK8sDiagnosticsResponse.K8sEvent> listRelatedEvents(
            KubernetesClient client,
            String namespace,
            String deploymentName,
            Long jobId,
            List<FlinkK8sDiagnosticsResponse.PodStatus> pods) {
        try {
            List<String> podNames = pods.stream()
                    .map(FlinkK8sDiagnosticsResponse.PodStatus::getName)
                    .filter(StringUtils::hasText)
                    .toList();
            return client.genericKubernetesResources(eventContext())
                    .inNamespace(namespace)
                    .list()
                    .getItems()
                    .stream()
                    .filter(event -> isRelatedEvent(event, deploymentName, jobId, podNames))
                    .map(this::toK8sEvent)
                    .sorted((left, right) -> Objects.toString(right.getTimestamp(), "").compareTo(Objects.toString(left.getTimestamp(), "")))
                    .limit(30)
                    .toList();
        } catch (Exception e) {
            log.warn("Failed to list K8s events for deployment={}: {}", deploymentName, e.getMessage());
            return List.of();
        }
    }

    private boolean isRelatedEvent(GenericKubernetesResource event, String deploymentName, Long jobId, List<String> podNames) {
        String involvedName = stringValue(event.get("involvedObject", "name"));
        if (StringUtils.hasText(involvedName) && (involvedName.contains(deploymentName) || podNames.contains(involvedName))) {
            return true;
        }
        String message = stringValue(event.get("message"));
        if (StringUtils.hasText(message) && message.contains(deploymentName)) {
            return true;
        }
        return jobId != null && StringUtils.hasText(message) && message.contains("rayflow.io/job-id=" + jobId);
    }

    private FlinkK8sDiagnosticsResponse.K8sEvent toK8sEvent(GenericKubernetesResource event) {
        return FlinkK8sDiagnosticsResponse.K8sEvent.builder()
                .type(stringValue(event.get("type")))
                .reason(stringValue(event.get("reason")))
                .message(stringValue(event.get("message")))
                .involvedObjectKind(stringValue(event.get("involvedObject", "kind")))
                .involvedObjectName(stringValue(event.get("involvedObject", "name")))
                .timestamp(firstText(
                        stringValue(event.get("lastTimestamp")),
                        stringValue(event.get("eventTime")),
                        stringValue(event.get("firstTimestamp")),
                        event.getMetadata() == null ? null : event.getMetadata().getCreationTimestamp()
                ))
                .count(intValue(event.get("count")))
                .build();
    }

    private String readJobManagerLog(KubernetesClient client, String namespace, List<FlinkK8sDiagnosticsResponse.PodStatus> pods) {
        String podName = pods.stream()
                .map(FlinkK8sDiagnosticsResponse.PodStatus::getName)
                .filter(StringUtils::hasText)
                .filter(name -> name.toLowerCase(Locale.ROOT).contains("jobmanager"))
                .findFirst()
                .orElse(null);
        if (!StringUtils.hasText(podName)) {
            return null;
        }
        try {
            return client.pods().inNamespace(namespace).withName(podName).tailingLines(200).getLog();
        } catch (Exception e) {
            log.warn("Failed to read JobManager log: pod={}, error={}", podName, e.getMessage());
            return "读取 JobManager 日志失败: " + e.getMessage();
        }
    }

    private String toYaml(GenericKubernetesResource resource) {
        try {
            return Serialization.asYaml(resource);
        } catch (Exception e) {
            return resource == null ? null : resource.toString();
        }
    }

    private String namespace(FlinkCluster cluster) {
        return StringUtils.hasText(cluster.getNamespaceName()) ? cluster.getNamespaceName().trim() : "default";
    }

    private String deploymentName(FlinkJob job) {
        String base = INVALID_NAME_CHARS.matcher(job.getJobName().toLowerCase(Locale.ROOT)).replaceAll("-");
        base = base.replaceAll("^-+", "").replaceAll("-+$", "");
        if (!StringUtils.hasText(base)) {
            base = "rayflow-job";
        }
        String suffix = "-j" + job.getId()
                + (job.getCurrentExecutionId() == null ? "" : "-e" + job.getCurrentExecutionId());
        int maxBaseLength = Math.max(1, 63 - suffix.length());
        if (base.length() > maxBaseLength) {
            base = base.substring(0, maxBaseLength).replaceAll("-+$", "");
        }
        return base + suffix;
    }

    public String deploymentNameFor(FlinkJob job) {
        return deploymentName(job);
    }

    static String operatorFlinkVersion(FlinkCluster cluster) {
        String version = firstText(cluster.getFlinkVersion(), cluster.getImage());
        if (!StringUtils.hasText(version)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 运行时缺少 Flink 版本");
        }
        java.util.regex.Matcher matcher = Pattern.compile("(?:^|:)(\\d+)\\.(\\d+)").matcher(version);
        if (!matcher.find()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "无法识别 K8s Application Flink 版本: " + version);
        }
        return "v" + matcher.group(1) + "_" + matcher.group(2);
    }

    static void appendJobStorageDirectories(
            Map<String, Object> configuration,
            FlinkJob job,
            FlinkCluster cluster) {
        putJobStorageDirectory(
                configuration,
                "execution.checkpointing.dir",
                "state.checkpoints.dir",
                cluster == null ? null : cluster.getCheckpointDir(),
                job);
        putJobStorageDirectory(
                configuration,
                "execution.checkpointing.savepoint-dir",
                "state.savepoints.dir",
                cluster == null ? null : cluster.getSavepointDir(),
                job);
    }

    static String jobStorageDirectory(String baseDirectory, FlinkJob job) {
        if (!StringUtils.hasText(baseDirectory) || job == null) {
            return null;
        }
        String normalizedName = Normalizer.normalize(
                        StringUtils.hasText(job.getJobName()) ? job.getJobName() : "rayflow-job",
                        Normalizer.Form.NFKC)
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N}._-]+", "-")
                .replaceAll("-+", "-")
                .replaceAll("^[.-]+|[.-]+$", "");
        if (!StringUtils.hasText(normalizedName)) {
            normalizedName = "rayflow-job";
        }
        if (normalizedName.length() > 80) {
            normalizedName = normalizedName.substring(0, 80).replaceAll("[.-]+$", "");
        }
        String jobDirectory = normalizedName + "-j" + (job.getId() == null ? "unknown" : job.getId());
        return baseDirectory.trim().replaceAll("/+$", "") + "/" + jobDirectory;
    }

    private static void putJobStorageDirectory(
            Map<String, Object> configuration,
            String currentKey,
            String legacyKey,
            String baseDirectory,
            FlinkJob job) {
        if (configuration.containsKey(currentKey) || configuration.containsKey(legacyKey)) {
            return;
        }
        String directory = jobStorageDirectory(baseDirectory, job);
        if (StringUtils.hasText(directory)) {
            configuration.put(currentKey, directory);
        }
    }

    private static String escapeJson(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private static Boolean schemaSupportsFlinkVersion(JsonNode node, String expected) {
        if (node == null || node.isMissingNode() || node.isNull()) {
            return null;
        }
        if (node.isObject()) {
            JsonNode versionNode = node.get("flinkVersion");
            if (versionNode != null && versionNode.path("enum").isArray()) {
                for (JsonNode value : versionNode.path("enum")) {
                    if (expected.equals(value.asText())) {
                        return true;
                    }
                }
                return false;
            }
            var fields = node.fields();
            while (fields.hasNext()) {
                Boolean result = schemaSupportsFlinkVersion(fields.next().getValue(), expected);
                if (result != null) {
                    return result;
                }
            }
        } else if (node.isArray()) {
            for (JsonNode child : node) {
                Boolean result = schemaSupportsFlinkVersion(child, expected);
                if (result != null) {
                    return result;
                }
            }
        }
        return null;
    }

    static String mapStatus(String jobState, String lifecycleState, String jobManagerDeploymentStatus, String error) {
        if (StringUtils.hasText(jobState)) {
            String normalizedJobState = jobState.trim().toUpperCase(Locale.ROOT);
            switch (normalizedJobState) {
                case "FINISHED":
                    return "FINISHED";
                case "FAILED", "FAILING", "ERROR":
                    return "FAILED";
                case "CANCELED", "CANCELLING":
                    return "CANCELED";
                default:
                    break;
            }
        }
        String state = firstText(jobState, lifecycleState, jobManagerDeploymentStatus);
        if (isFatalOperatorError(error) || isFailedState(lifecycleState) || isFailedState(jobManagerDeploymentStatus)) {
            return "FAILED";
        }
        if (!StringUtils.hasText(state)) {
            return "SUBMITTING";
        }
        return switch (state.trim().toUpperCase(Locale.ROOT)) {
            case "RUNNING", "DEPLOYED", "DEPLOYED_NOT_READY", "STABLE", "RECONCILING", "INITIALIZING", "CREATED" -> "RUNNING";
            case "FINISHED" -> "FINISHED";
            case "FAILED", "FAILING", "ERROR" -> "FAILED";
            case "CANCELED", "CANCELLING" -> "CANCELED";
            case "SUSPENDED" -> "SUSPENDED";
            default -> "RUNNING";
        };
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

    private static boolean isFailedState(String state) {
        return StringUtils.hasText(state)
                && switch (state.trim().toUpperCase(Locale.ROOT)) {
                    case "FAILED", "FAILING", "ERROR", "DEPLOYMENT_FAILED" -> true;
                    default -> false;
                };
    }

    private static boolean isFatalOperatorError(String error) {
        if (!StringUtils.hasText(error)) {
            return false;
        }
        String normalized = error.toUpperCase(Locale.ROOT);
        return normalized.contains("VALIDATIONEXCEPTION")
                || normalized.contains("ERRIMAGEPULL")
                || normalized.contains("IMAGEPULLBACKOFF")
                || normalized.contains("CRASHLOOPBACKOFF")
                || normalized.contains("NO MATCH FOR PLATFORM")
                || normalized.contains("FAILED TO PULL")
                || normalized.contains("BACK-OFF")
                || normalized.contains("CLASSNOTFOUNDEXCEPTION")
                || normalized.contains("NOCLASSDEFFOUNDERROR");
    }

    private static String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static Integer intValue(Object value) {
        if (value instanceof Number number) {
            return number.intValue();
        }
        if (!StringUtils.hasText(stringValue(value))) {
            return null;
        }
        try {
            return Integer.parseInt(String.valueOf(value));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String firstText(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value;
            }
        }
        return null;
    }

    public record OperatorStatus(String status, String errorLog, String statusSnapshot) {}

    public record OperatorSavepointTrigger(String requestId, String status) {}

    public record OperatorSavepointStatus(String requestId, String location, String status) {}
}
