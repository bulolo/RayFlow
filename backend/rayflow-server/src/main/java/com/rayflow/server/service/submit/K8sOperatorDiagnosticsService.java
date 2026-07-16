package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import io.fabric8.kubernetes.api.model.ContainerStatus;
import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import io.fabric8.kubernetes.api.model.Pod;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext;
import io.fabric8.kubernetes.client.utils.Serialization;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

@Slf4j
@Service
@RequiredArgsConstructor
public class K8sOperatorDiagnosticsService {

    private static final String FLINK_DEPLOYMENT_KIND = "FlinkDeployment";

    private final KubernetesClientFactory kubernetesClientFactory;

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
                    .operatorStatus(K8sOperatorJobPolicy.mapStatus(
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
                    .jobManagerMemory(resourceQuantity(resource, "jobManager", "memory"))
                    .jobManagerCpu(resourceQuantity(resource, "jobManager", "cpu"))
                    .taskManagerMemory(resourceQuantity(resource, "taskManager", "memory"))
                    .taskManagerCpu(resourceQuantity(resource, "taskManager", "cpu"))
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

    private KubernetesClient client(FlinkCluster cluster) {
        return kubernetesClientFactory.create(cluster, namespace(cluster));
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

    private static String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static String resourceQuantity(GenericKubernetesResource resource, String component, String name) {
        return stringValue(resource.get("spec", component, "resource", name));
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
}
