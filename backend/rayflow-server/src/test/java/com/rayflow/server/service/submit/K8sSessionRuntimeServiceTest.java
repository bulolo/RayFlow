package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class K8sSessionRuntimeServiceTest {
    @Test
    void repeatedStartNeverReplacesAnOwnedSharedDeployment() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var preflight = org.mockito.Mockito.mock(K8sOperatorPreflightService.class);
        var manifest = org.mockito.Mockito.mock(K8sFlinkDeploymentManifestBuilder.class);
        var cluster = session();
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        var resource = new io.fabric8.kubernetes.api.model.GenericKubernetesResource();
        resource.setMetadata(new io.fabric8.kubernetes.api.model.ObjectMetaBuilder().withLabels(Map.of("rayflow.io/runtime-id", "1", "rayflow.io/tenant-id", "2")).build());
        stubResource(client, cluster, resource);
        var service = new K8sSessionRuntimeService(factory, manifest, preflight, null);
        service.start(cluster);
        service.start(cluster);
        org.mockito.Mockito.verifyNoInteractions(manifest);
        org.mockito.Mockito.verify(client, org.mockito.Mockito.never()).load(org.mockito.ArgumentMatchers.any(java.io.InputStream.class));
        resource.getMetadata().setDeletionTimestamp("2026-09-14T00:00:00Z");
        assertThrows(BusinessException.class, () -> service.start(cluster));
    }
    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void restProbeAndStopProtectSharedJobsEndToEnd() throws Exception {
        var http = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        var jobs = new java.util.concurrent.atomic.AtomicReference<>("{\"jobs\":[{\"state\":\"RUNNING\"}]}");
        http.createContext("/", exchange -> {
            String body = exchange.getRequestURI().getPath().equals("/overview")
                    ? "{\"flink-version\":\"2.2.1\"}" : jobs.get();
            byte[] bytes = body.getBytes(java.nio.charset.StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (var out = exchange.getResponseBody()) { out.write(bytes); }
        });
        http.start();
        try {
            var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class);
            var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
            var cluster = session();
            org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
            org.mockito.Mockito.when(client.getMasterUrl()).thenReturn(new java.net.URL("http://127.0.0.1"));
            var resource = new io.fabric8.kubernetes.api.model.GenericKubernetesResource();
            resource.setMetadata(new io.fabric8.kubernetes.api.model.ObjectMetaBuilder().withLabels(Map.of("rayflow.io/runtime-id", "1", "rayflow.io/tenant-id", "2")).build());
            resource.setAdditionalProperty("status", Map.of("jobManagerDeploymentStatus", "READY"));
            var named = stubResource(client, cluster, resource);
            var services = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.MixedOperation.class);
            var namespaced = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.NonNamespaceOperation.class);
            var rest = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.ServiceResource.class);
            org.mockito.Mockito.when(client.services()).thenReturn(services);
            org.mockito.Mockito.when(services.inNamespace("test")).thenReturn(namespaced);
            org.mockito.Mockito.when(namespaced.withName(K8sSessionRuntimeService.deploymentName(cluster) + "-rest")).thenReturn(rest);
            org.mockito.Mockito.when(rest.get()).thenReturn(new io.fabric8.kubernetes.api.model.ServiceBuilder()
                    .withNewSpec().withType("NodePort").addNewPort().withName("rest").withPort(8081)
                    .withNodePort(http.getAddress().getPort()).endPort().endSpec().build());
            var properties = new com.rayflow.server.config.properties.RayflowFlinkProperties(1, null, 1000, 1000, 1000, null, null, null, null, null);
            var service = new K8sSessionRuntimeService(factory, null, null, properties);
            assertEquals("RUNNING", service.status(cluster).status());
            assertThrows(BusinessException.class, () -> service.stop(cluster));
            org.mockito.Mockito.verify(named, org.mockito.Mockito.never()).delete();
            jobs.set("{\"jobs\":[{\"state\":\"FINISHED\"}]}");
            service.stop(cluster);
            org.mockito.Mockito.verify(named).delete();
        } finally { http.stop(0); }
    }
    @Test
    void absentResourceIsStoppedAndStopIsIdempotent() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class, org.mockito.Mockito.RETURNS_DEEP_STUBS);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var cluster = session();
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        stubResource(client, cluster, null);
        var service = new K8sSessionRuntimeService(factory, null, null, null);
        assertEquals("STOPPED", service.status(cluster).status());
        assertDoesNotThrow(() -> service.stop(cluster));
        org.mockito.Mockito.verify(client, org.mockito.Mockito.never()).services();
    }

    @Test
    void refusesForeignResourceBeforeAnyRestOrDeleteOperation() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class, org.mockito.Mockito.RETURNS_DEEP_STUBS);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var cluster = session();
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        var resource = new io.fabric8.kubernetes.api.model.GenericKubernetesResource();
        resource.setMetadata(new io.fabric8.kubernetes.api.model.ObjectMetaBuilder().withLabels(Map.of("rayflow.io/runtime-id", "999")).build());
        stubResource(client, cluster, resource);
        var service = new K8sSessionRuntimeService(factory, null, null, null);
        assertThrows(BusinessException.class, () -> service.stop(cluster));
        org.mockito.Mockito.verify(client, org.mockito.Mockito.never()).services();
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private static io.fabric8.kubernetes.client.dsl.Resource stubResource(io.fabric8.kubernetes.client.KubernetesClient client,
            com.rayflow.server.model.entity.FlinkCluster cluster,
            io.fabric8.kubernetes.api.model.GenericKubernetesResource resource) {
        var operations = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.MixedOperation.class);
        var namespaced = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.NonNamespaceOperation.class);
        var named = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.Resource.class);
        org.mockito.Mockito.when(client.genericKubernetesResources(org.mockito.ArgumentMatchers.any(io.fabric8.kubernetes.client.dsl.base.ResourceDefinitionContext.class))).thenReturn(operations);
        org.mockito.Mockito.when(operations.inNamespace("test")).thenReturn(namespaced);
        org.mockito.Mockito.when(namespaced.withName(K8sSessionRuntimeService.deploymentName(cluster))).thenReturn(named);
        org.mockito.Mockito.when(named.get()).thenReturn(resource);
        return named;
    }

    private static com.rayflow.server.model.entity.FlinkCluster session() {
        var cluster = new com.rayflow.server.model.entity.FlinkCluster();
        cluster.setId(1L);
        cluster.setTenantId(2L);
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        cluster.setNamespaceName("test");
        return cluster;
    }
    @Test
    void permitsOnlyEmptyOrTerminalJobs() {
        assertDoesNotThrow(() -> K8sSessionRuntimeService.assertNoActiveJobs(Map.of("jobs", List.of())));
        for (String state : List.of("FINISHED", "FAILED", "CANCELED", "SUSPENDED")) {
            assertDoesNotThrow(() -> K8sSessionRuntimeService.assertNoActiveJobs(Map.of("jobs", List.of(Map.of("state", state)))));
        }
    }

    @Test
    void blocksRunningPendingAndUnknownJobs() {
        for (String state : List.of("RUNNING", "CREATED", "RESTARTING", "CANCELLING", "UNKNOWN")) {
            assertThrows(BusinessException.class, () -> K8sSessionRuntimeService.assertNoActiveJobs(Map.of("jobs", List.of(Map.of("state", state)))));
        }
        assertThrows(BusinessException.class, () -> K8sSessionRuntimeService.assertNoActiveJobs(null));
        assertThrows(BusinessException.class, () -> K8sSessionRuntimeService.assertNoActiveJobs(Map.of()));
    }
}
