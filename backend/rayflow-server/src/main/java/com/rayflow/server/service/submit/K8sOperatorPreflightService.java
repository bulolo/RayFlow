package com.rayflow.server.service.submit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

@Slf4j
@Service
@RequiredArgsConstructor
public class K8sOperatorPreflightService {

    private static final String FLINK_DEPLOYMENT_CRD_NAME = "flinkdeployments.flink.apache.org";

    private final ObjectMapper objectMapper;
    private final KubernetesClientFactory kubernetesClientFactory;

    public void preflight(FlinkCluster cluster) {
        String namespace = namespace(cluster);
        try (KubernetesClient client = client(cluster)) {
            if (client.namespaces().withName(namespace).get() == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kubernetes Namespace 不存在: " + namespace);
            }
            ensureFlinkDeploymentCrd(client);
            String flinkVersion = K8sOperatorJobPolicy.operatorFlinkVersion(cluster);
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
                .withKind("FlinkDeployment")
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

    private String namespace(FlinkCluster cluster) {
        return StringUtils.hasText(cluster.getNamespaceName()) ? cluster.getNamespaceName().trim() : "default";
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
}
