package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

@Slf4j
@Service
@RequiredArgsConstructor
public class K8sOperatorSavepointService {

    private final KubernetesClientFactory kubernetesClientFactory;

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

    public OperatorSavepointStatus getLatestSavepoint(
            FlinkCluster cluster,
            String deploymentName,
            String expectedRequestId,
            boolean upgradeSavepoint) {
        if (!StringUtils.hasText(deploymentName)) {
            return null;
        }
        try (KubernetesClient client = client(cluster)) {
            if (!upgradeSavepoint) {
                OperatorSavepointStatus deploymentStatus = getMatchingDeploymentSavepointStatus(client, cluster, deploymentName, expectedRequestId);
                if (deploymentStatus != null) return deploymentStatus;
            }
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
                    .filter(snapshot -> createdAfterTrigger(snapshot, expectedRequestId))
                    .min(Comparator.comparing(snapshot -> Objects.toString(
                            snapshot.getMetadata() == null ? null : snapshot.getMetadata().getCreationTimestamp(), "")))
                    .orElse(null);
            OperatorSavepointStatus snapshotStatus = savepointStatusFromStateSnapshot(stateSnapshot);
            if (snapshotStatus != null) {
                return snapshotStatus;
            }

            return getMatchingDeploymentSavepointStatus(client, cluster, deploymentName, expectedRequestId);
        } catch (Exception e) {
            log.warn("Failed to read Operator savepoint status: deployment={}, error={}", deploymentName, e.getMessage());
            return null;
        }
    }

    // FlinkDeployment and FlinkStateSnapshot are distinct Operator status sources,
    // not RayFlow release-version compatibility branches. Keep both readers.
    private OperatorSavepointStatus getMatchingDeploymentSavepointStatus(
            KubernetesClient client,
            FlinkCluster cluster,
            String deploymentName,
            String expectedRequestId) {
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
        if (!Objects.equals(expectedRequestId, nonce)) {
            return null;
        }
        String status = StringUtils.hasText(location)
                ? "COMPLETED"
                : StringUtils.hasText(triggerId) ? "TRIGGERING" : "PENDING";
        return new OperatorSavepointStatus(nonce, location, status);
    }

    static boolean createdAfterTrigger(GenericKubernetesResource snapshot, String expectedRequestId) {
        if (!StringUtils.hasText(expectedRequestId) || snapshot == null || snapshot.getMetadata() == null) {
            return false;
        }
        try {
            long triggerMillis = Long.parseLong(expectedRequestId);
            String createdAt = snapshot.getMetadata().getCreationTimestamp();
            return StringUtils.hasText(createdAt) && Instant.parse(createdAt).toEpochMilli() >= triggerMillis;
        } catch (Exception ignored) {
            return false;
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

    private KubernetesClient client(FlinkCluster cluster) {
        return kubernetesClientFactory.create(cluster, namespace(cluster));
    }

    private ResourceDefinitionContext flinkDeploymentContext() {
        return new ResourceDefinitionContext.Builder()
                .withGroup("flink.apache.org")
                .withVersion("v1beta1")
                .withKind("FlinkDeployment")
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

    private static String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    public record OperatorSavepointTrigger(String requestId, String status) {}

    public record OperatorSavepointStatus(String requestId, String location, String status) {}
}
