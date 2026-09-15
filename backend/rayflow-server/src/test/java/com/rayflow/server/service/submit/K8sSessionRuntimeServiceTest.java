package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class K8sSessionRuntimeServiceTest {
    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void newRestOnlySessionCreatesClusterWithoutGatewayDeployment() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class, org.mockito.Mockito.RETURNS_DEEP_STUBS);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var preflight = org.mockito.Mockito.mock(K8sOperatorPreflightService.class);
        var manifest = org.mockito.Mockito.mock(K8sFlinkDeploymentManifestBuilder.class);
        var cluster = session();
        cluster.setGatewayAutoStart(false);
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        var resource = new io.fabric8.kubernetes.api.model.GenericKubernetesResource();
        resource.setMetadata(new io.fabric8.kubernetes.api.model.ObjectMetaBuilder().withUid("new-session")
                .withLabels(Map.of("rayflow.io/runtime-id", "1", "rayflow.io/tenant-id", "2")).build());
        var named = stubResource(client, cluster, null);
        org.mockito.Mockito.when(named.get()).thenReturn(null, resource);
        K8sSessionGatewayTest.stubGateway(client, cluster);
        org.mockito.Mockito.when(manifest.buildSession(cluster, K8sSessionRuntimeService.deploymentName(cluster))).thenReturn("apiVersion: flink.apache.org/v1beta1");
        var loaded = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.NamespaceListVisitFromServerGetDeleteRecreateWaitApplicable.class);
        var inNamespace = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.dsl.ListVisitFromServerGetDeleteRecreateWaitApplicable.class);
        org.mockito.Mockito.when(client.load(org.mockito.ArgumentMatchers.any(java.io.InputStream.class))).thenReturn(loaded);
        org.mockito.Mockito.when(loaded.inNamespace("test")).thenReturn(inNamespace);
        new K8sSessionRuntimeService(factory, manifest, preflight, null).start(cluster);
        org.mockito.Mockito.verify(client).load(org.mockito.ArgumentMatchers.any(java.io.InputStream.class));
        org.mockito.Mockito.verify(client.apps().deployments().inNamespace("test"), org.mockito.Mockito.never())
                .resource(org.mockito.ArgumentMatchers.any(io.fabric8.kubernetes.api.model.apps.Deployment.class));
    }
    @Test
    void disabledAutoStartDoesNotDeployGatewayWhenStartingExistingSession() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var preflight = org.mockito.Mockito.mock(K8sOperatorPreflightService.class);
        var cluster = session();
        cluster.setGatewayAutoStart(false);
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        var resource = new io.fabric8.kubernetes.api.model.GenericKubernetesResource();
        resource.setMetadata(new io.fabric8.kubernetes.api.model.ObjectMetaBuilder().withUid("session-uid")
                .withLabels(Map.of("rayflow.io/runtime-id", "1", "rayflow.io/tenant-id", "2")).build());
        stubResource(client, cluster, resource);
        new K8sSessionRuntimeService(factory, null, preflight, null).start(cluster);
        org.mockito.Mockito.verify(client, org.mockito.Mockito.never()).apps();
        org.mockito.Mockito.verify(client, org.mockito.Mockito.never()).services();
        org.mockito.Mockito.verify(client, org.mockito.Mockito.never()).load(org.mockito.ArgumentMatchers.any(java.io.InputStream.class));
    }
    @Test
    void preservesGatewayStatusWhileJobManagerStartsOrRestDiscoveryFails() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var cluster = session();
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        var resource = new io.fabric8.kubernetes.api.model.GenericKubernetesResource();
        resource.setMetadata(new io.fabric8.kubernetes.api.model.ObjectMetaBuilder()
                .withUid("session-uid").withLabels(Map.of("rayflow.io/runtime-id", "1", "rayflow.io/tenant-id", "2")).build());
        stubResource(client, cluster, resource);
        K8sSessionGatewayTest.stubGateway(client, cluster);
        org.mockito.Mockito.when(client.apps().deployments().inNamespace("test").withName(K8sSessionGateway.name(cluster)).get())
                .thenReturn(K8sSessionGateway.deployment(cluster, resource));
        org.mockito.Mockito.when(client.services().inNamespace("test").withName(K8sSessionGateway.name(cluster)).get())
                .thenReturn(K8sSessionGateway.service(cluster, resource));
            var runtime = new K8sSessionRuntimeService(factory, null, null, null);
            var starting = runtime.status(cluster);
            assertEquals("STARTING", starting.status());
            assertEquals("STARTING", starting.gatewayStatus());
            assertEquals("http://rayflow-session-t2-r1-sql-gateway.test.svc:8083", starting.gatewayAddress());
            resource.setAdditionalProperty("status", Map.of("error", "JM failed"));
            assertEquals("STARTING", runtime.status(cluster).gatewayStatus());
            resource.setAdditionalProperty("status", Map.of("jobManagerDeploymentStatus", "READY"));
            var failed = runtime.status(cluster);
            assertEquals("UNREACHABLE", failed.status());
            assertEquals("STARTING", failed.gatewayStatus());
            assertEquals(starting.gatewayAddress(), failed.gatewayAddress());
    }
    @Test
    void repeatedStartNeverReplacesAnOwnedSharedDeployment() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class, org.mockito.Mockito.RETURNS_DEEP_STUBS);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var preflight = org.mockito.Mockito.mock(K8sOperatorPreflightService.class);
        var manifest = org.mockito.Mockito.mock(K8sFlinkDeploymentManifestBuilder.class);
        var cluster = session();
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        var resource = new io.fabric8.kubernetes.api.model.GenericKubernetesResource();
        resource.setMetadata(new io.fabric8.kubernetes.api.model.ObjectMetaBuilder().withName(K8sSessionRuntimeService.deploymentName(cluster)).withUid("session-uid").withLabels(Map.of("rayflow.io/runtime-id", "1", "rayflow.io/tenant-id", "2")).build());
        stubResource(client, cluster, resource);
        K8sSessionGatewayTest.stubGateway(client, cluster);
        org.mockito.Mockito.when(client.apps().deployments().inNamespace("test").withName(K8sSessionGateway.name(cluster)).get())
                .thenReturn(K8sSessionGateway.deployment(cluster, resource));
        org.mockito.Mockito.when(client.services().inNamespace("test").withName(K8sSessionGateway.name(cluster)).get())
                .thenReturn(K8sSessionGateway.service(cluster, resource));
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
            var status = service.status(cluster);
            assertEquals("RUNNING", status.status());
            assertEquals("UNREACHABLE", status.gatewayStatus()); // Gateway failure must not disable REST.
            assertNotNull(status.address());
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
        K8sSessionGatewayTest.stubGateway(client, cluster);
        var service = new K8sSessionRuntimeService(factory, null, null, null);
        assertEquals("STOPPED", service.status(cluster).status());
        assertDoesNotThrow(() -> service.stop(cluster));
    }

    @Test
    void waitsForGatewayGarbageCollectionBeforeReportingStoppedOrAllowingRecreation() {
        var client = org.mockito.Mockito.mock(io.fabric8.kubernetes.client.KubernetesClient.class);
        var factory = org.mockito.Mockito.mock(KubernetesClientFactory.class);
        var preflight = org.mockito.Mockito.mock(K8sOperatorPreflightService.class);
        var cluster = session();
        org.mockito.Mockito.when(factory.create(cluster, "test")).thenReturn(client);
        stubResource(client, cluster, null);
        K8sSessionGatewayTest.stubGateway(client, cluster);
        org.mockito.Mockito.when(client.apps().deployments().inNamespace("test").withName(K8sSessionGateway.name(cluster)).get())
                .thenReturn(new io.fabric8.kubernetes.api.model.apps.Deployment());
        var service = new K8sSessionRuntimeService(factory, null, preflight, null);
        assertEquals("STOPPING", service.status(cluster).status());
        assertTrue(service.exists(cluster));
        assertThrows(BusinessException.class, () -> service.start(cluster));
        org.mockito.Mockito.verify(client, org.mockito.Mockito.never()).load(org.mockito.ArgumentMatchers.any(java.io.InputStream.class));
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
