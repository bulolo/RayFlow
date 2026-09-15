package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import io.fabric8.kubernetes.api.model.*;
import io.fabric8.kubernetes.client.KubernetesClient;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class K8sSessionGatewayTest {
    @Test
    void independentStopAndStartOnlyScaleGatewayAndChecksRespectStoppedState() {
        var cluster = cluster();
        var client = mock(KubernetesClient.class);
        stubGateway(client, cluster);
        var deployment = K8sSessionGateway.deployment(cluster, owner());
        var named = client.apps().deployments().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster));
        when(named.get()).thenReturn(deployment);
        when(client.services().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster)).get())
                .thenReturn(K8sSessionGateway.service(cluster, owner()));
        K8sSessionGateway.stop(client, cluster, owner());
        verify(named).scale(0);
        deployment.getSpec().setReplicas(0);
        assertEquals("STOPPED", K8sSessionGateway.status(client, cluster, owner(), null).status());
        K8sSessionGateway.ensure(client, cluster, owner());
        verify(named, never()).scale(1); // Repair/check must not restart a deliberately stopped Gateway.
        K8sSessionGateway.stop(client, cluster, owner());
        verify(named, times(1)).scale(0);
        cluster.setGatewayHeapMiB(256);
        K8sSessionGateway.start(client, cluster, owner());
        var edit = org.mockito.ArgumentCaptor.forClass(java.util.function.UnaryOperator.class);
        verify(named).edit(edit.capture());
        var updated = (io.fabric8.kubernetes.api.model.apps.Deployment) edit.getValue().apply(deployment);
        assertEquals(1, updated.getSpec().getReplicas());
        assertTrue(updated.getSpec().getTemplate().getSpec().getContainers().get(0).getEnv().stream()
                .anyMatch(e -> "FLINK_ENV_JAVA_OPTS_SQL_GATEWAY".equals(e.getName()) && e.getValue().contains("-Xmx256m")));
        assertEquals(new Quantity("1024Mi"), updated.getSpec().getTemplate().getSpec().getContainers().get(0).getResources().getLimits().get("memory"));
        verify(client, never()).genericKubernetesResources(any(io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext.class));
    }
    @Test
    void customResourcesReachGatewayPodWithoutChangingSessionResources() {
        var cluster = cluster();
        cluster.setGatewayCpuRequest(0.1);
        cluster.setGatewayCpuLimit(0.25);
        cluster.setGatewayMemoryRequestMiB(512);
        cluster.setGatewayMemoryLimitMiB(768);
        cluster.setGatewayHeapMiB(256);
        cluster.setDefaultJobManagerMemory("2Gi");
        var container = K8sSessionGateway.deployment(cluster, owner()).getSpec().getTemplate().getSpec().getContainers().get(0);
        assertEquals(new Quantity("0.1"), container.getResources().getRequests().get("cpu"));
        assertEquals(new Quantity("768Mi"), container.getResources().getLimits().get("memory"));
        assertEquals("2Gi", cluster.getDefaultJobManagerMemory());
        assertTrue(container.getEnv().stream().anyMatch(e -> "FLINK_ENV_JAVA_OPTS_SQL_GATEWAY".equals(e.getName()) && e.getValue().contains("-Xmx256m")));
    }

    @Test
    void reportsLatestMountWarningAndIgnoresNormalEvents() {
        var older = new EventBuilder().withType("Warning").withReason("FailedMount")
                .withMessage("old").withLastTimestamp("2026-09-15T01:00:00Z").build();
        var latest = new EventBuilder().withType("Warning").withReason("FailedAttachVolume")
                .withMessage("volume unavailable").withLastTimestamp("2026-09-15T02:00:00Z").build();
        assertEquals("FailedAttachVolume: volume unavailable", K8sSessionGateway.mountFailure(java.util.List.of(latest, older)));
        assertNull(K8sSessionGateway.mountFailure(java.util.List.of(new EventBuilder()
                .withType("Normal").withReason("Pulled").build())));
    }
    @Test
    void reportsSchedulingAndContainerStartupFailures() {
        Pod pod = new PodBuilder().withNewStatus().addNewCondition()
                .withType("PodScheduled").withStatus("False").withReason("Unschedulable")
                .withMessage("Insufficient memory").endCondition().endStatus().build();
        assertEquals("Unschedulable: Insufficient memory", K8sSessionGateway.podStartupProblem(pod));
        pod = new PodBuilder().withNewStatus().addNewContainerStatus().withName("sql-gateway")
                .withNewState().withNewWaiting().withReason("CrashLoopBackOff").withMessage("back-off")
                .endWaiting().endState().endContainerStatus().endStatus().build();
        assertEquals("sql-gateway: CrashLoopBackOff back-off", K8sSessionGateway.podStartupProblem(pod));
        pod.getStatus().getContainerStatuses().get(0).getState().getWaiting().setReason("ContainerCreating");
        assertNull(K8sSessionGateway.podStartupProblem(pod));
        assertNull(K8sSessionGateway.podStartupProblem(new Pod()));
    }
    @SuppressWarnings({"rawtypes", "unchecked"})
    static void stubGateway(KubernetesClient client, FlinkCluster cluster) {
        var apps = mock(io.fabric8.kubernetes.client.dsl.AppsAPIGroupDSL.class);
        var deployments = mock(io.fabric8.kubernetes.client.dsl.MixedOperation.class);
        var namespacedDeployments = mock(io.fabric8.kubernetes.client.dsl.NonNamespaceOperation.class);
        var deployment = mock(io.fabric8.kubernetes.client.dsl.RollableScalableResource.class);
        when(client.apps()).thenReturn(apps);
        when(apps.deployments()).thenReturn(deployments);
        when(deployments.inNamespace(cluster.getNamespaceName())).thenReturn(namespacedDeployments);
        when(namespacedDeployments.withName(K8sSessionGateway.name(cluster))).thenReturn(deployment);
        when(namespacedDeployments.resource(any(io.fabric8.kubernetes.api.model.apps.Deployment.class))).thenReturn(deployment);
        var services = mock(io.fabric8.kubernetes.client.dsl.MixedOperation.class);
        var namespacedServices = mock(io.fabric8.kubernetes.client.dsl.NonNamespaceOperation.class);
        var service = mock(io.fabric8.kubernetes.client.dsl.ServiceResource.class);
        when(client.services()).thenReturn(services);
        when(services.inNamespace(cluster.getNamespaceName())).thenReturn(namespacedServices);
        when(namespacedServices.withName(K8sSessionGateway.name(cluster))).thenReturn(service);
        when(namespacedServices.resource(any(Service.class))).thenReturn(service);
    }
    private FlinkCluster cluster() {
        var cluster = new FlinkCluster();
        cluster.setId(6L);
        cluster.setTenantId(1L);
        cluster.setNamespaceName("flink-dev");
        cluster.setImage("registry/flink:2.2.1");
        cluster.setImagePullPolicy("IfNotPresent");
        cluster.setServiceAccount("flink");
        cluster.setServiceExposureType("NODE_PORT");
        return cluster;
    }

    private GenericKubernetesResource owner() {
        var owner = new GenericKubernetesResource();
        owner.setMetadata(new ObjectMetaBuilder().withName("rayflow-session-t1-r6").withUid("session-uid").build());
        return owner;
    }

    @Test
    void gatewayUsesSessionConfigAndSameImageButHasIndependentResources() {
        var cluster = cluster();
        cluster.setPodTemplate("""
                apiVersion: v1
                kind: Pod
                spec:
                  nodeSelector: {env: dev}
                  imagePullSecrets: [{name: image-registry-secret}]
                  volumes:
                    - name: points
                      persistentVolumeClaim: {claimName: flink-points-pvc}
                  containers:
                    - name: flink-main-container
                      env: [{name: EXAMPLE, value: configured}]
                      volumeMounts: [{name: points, mountPath: /mnt/points}]
                    - name: unrelated-sidecar
                      image: other
                """);
        var deployment = K8sSessionGateway.deployment(cluster, owner());
        var pod = deployment.getSpec().getTemplate().getSpec();
        var gateway = pod.getContainers().get(0);
        assertEquals(1, pod.getContainers().size());
        assertEquals(cluster.getImage(), gateway.getImage());
        assertEquals("flink", pod.getServiceAccountName());
        assertEquals(Map.of("env", "dev"), pod.getNodeSelector());
        assertEquals("image-registry-secret", pod.getImagePullSecrets().get(0).getName());
        assertTrue(gateway.getArgs().contains("-Dexecution.target=remote"));
        assertTrue(gateway.getArgs().contains("-Drest.address=rayflow-session-t1-r6-rest.flink-dev.svc"));
        assertTrue(gateway.getEnv().stream().anyMatch(e -> "EXAMPLE".equals(e.getName())));
        assertTrue(gateway.getEnv().stream().anyMatch(e -> "FLINK_ENV_JAVA_OPTS_SQL_GATEWAY".equals(e.getName()) && e.getValue().contains("-Xmx512m")));
        assertTrue(gateway.getVolumeMounts().stream().anyMatch(m -> "/mnt/points".equals(m.getMountPath())));
        assertTrue(pod.getVolumes().stream().anyMatch(v -> v.getConfigMap() != null && "flink-config-rayflow-session-t1-r6".equals(v.getConfigMap().getName())));
        assertEquals(new Quantity("1024Mi"), gateway.getResources().getLimits().get("memory"));
        assertEquals("/v1/info", gateway.getReadinessProbe().getHttpGet().getPath());
        assertEquals("session-uid", deployment.getMetadata().getOwnerReferences().get(0).getUid());
        assertEquals(deployment.getSpec().getSelector().getMatchLabels(), K8sSessionGateway.service(cluster, owner()).getSpec().getSelector());
    }

    @Test
    void exposureFollowsSessionAndKubernetesAllocatesNodePort() {
        var cluster = cluster();
        var service = K8sSessionGateway.service(cluster, owner());
        assertEquals("NodePort", service.getSpec().getType());
        assertNull(service.getSpec().getPorts().get(0).getNodePort());
        assertEquals(8083, service.getSpec().getPorts().get(0).getPort());
        cluster.setServiceExposureType("LOAD_BALANCER");
        assertEquals("LoadBalancer", K8sSessionGateway.service(cluster, owner()).getSpec().getType());
        cluster.setServiceExposureType("CLUSTER_IP");
        assertEquals("ClusterIP", K8sSessionGateway.service(cluster, owner()).getSpec().getType());
    }

    @Test
    void repeatedEnsureDoesNotReplaceExistingResourcesAndRepairsOnlyMissingService() {
        var client = mock(KubernetesClient.class, RETURNS_DEEP_STUBS);
        var cluster = cluster();
        stubGateway(client, cluster);
        var deployments = client.apps().deployments().inNamespace("flink-dev");
        var services = client.services().inNamespace("flink-dev");
        when(deployments.withName(K8sSessionGateway.name(cluster)).get()).thenReturn(K8sSessionGateway.deployment(cluster, owner()));
        when(services.withName(K8sSessionGateway.name(cluster)).get()).thenReturn(K8sSessionGateway.service(cluster, owner()));
        K8sSessionGateway.ensure(client, cluster, owner());
        K8sSessionGateway.ensure(client, cluster, owner());
        verify(deployments, never()).resource(any(io.fabric8.kubernetes.api.model.apps.Deployment.class));
        verify(services, never()).resource(any(Service.class));
        when(services.withName(K8sSessionGateway.name(cluster)).get()).thenReturn(null);
        K8sSessionGateway.ensure(client, cluster, owner());
        verify(services).resource(any(Service.class));
        verify(deployments, never()).resource(any(io.fabric8.kubernetes.api.model.apps.Deployment.class));
    }

    @Test
    void foreignOrOldOwnerIsNeverAdopted() {
        var cluster = cluster();
        var service = K8sSessionGateway.service(cluster, owner());
        service.getMetadata().getOwnerReferences().get(0).setUid("previous-session-uid");
        assertThrows(BusinessException.class, () -> K8sSessionGateway.assertOwned(service, cluster, owner()));
        var client = mock(KubernetesClient.class, RETURNS_DEEP_STUBS);
        stubGateway(client, cluster);
        when(client.apps().deployments().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster)).get()).thenReturn(null);
        when(client.services().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster)).get()).thenReturn(service);
        assertThrows(BusinessException.class, () -> K8sSessionGateway.ensure(client, cluster, owner()));
        verify(client.apps().deployments().inNamespace("flink-dev"), never()).resource(any(io.fabric8.kubernetes.api.model.apps.Deployment.class));
    }

    @Test
    void discoversGatewayNodePortAndProbesRealHttpSessionWithoutAffectingRest() throws Exception {
        var http = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        http.createContext("/", exchange -> {
            byte[] body = "{\"sessionHandle\":\"probe-session\"}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) { output.write(body); }
        });
        http.start();
        try {
            var cluster = cluster();
            var client = mock(KubernetesClient.class);
            stubGateway(client, cluster);
            when(client.getMasterUrl()).thenReturn(new java.net.URL("http://127.0.0.1"));
            var deployment = K8sSessionGateway.deployment(cluster, owner());
            deployment.setStatus(new io.fabric8.kubernetes.api.model.apps.DeploymentStatusBuilder().withAvailableReplicas(1).build());
            var service = K8sSessionGateway.service(cluster, owner());
            service.getSpec().getPorts().get(0).setNodePort(http.getAddress().getPort());
            when(client.apps().deployments().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster)).get()).thenReturn(deployment);
            when(client.services().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster)).get()).thenReturn(service);
            var properties = new com.rayflow.server.config.properties.RayflowFlinkProperties(1, null, 1000, 1000, 1000, null, null, null, null, null);
            var status = K8sSessionGateway.status(client, cluster, owner(), properties);
            assertEquals("RUNNING", status.status());
            assertEquals("http://127.0.0.1:" + http.getAddress().getPort(), status.address());
            deployment.getStatus().setAvailableReplicas(0);
            assertEquals("STARTING", K8sSessionGateway.status(client, cluster, owner(), properties).status());
            when(client.services().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster)).get()).thenReturn(null);
            assertEquals("UNREACHABLE", K8sSessionGateway.status(client, cluster, owner(), properties).status());
            when(client.apps().deployments().inNamespace("flink-dev").withName(K8sSessionGateway.name(cluster)).get()).thenReturn(null);
            assertEquals("NOT_CONFIGURED", K8sSessionGateway.status(client, cluster, owner(), properties).status());
        } finally { http.stop(0); }
    }
}
