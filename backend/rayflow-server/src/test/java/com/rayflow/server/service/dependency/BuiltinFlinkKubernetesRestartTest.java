package com.rayflow.server.service.dependency;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.fabric8.kubernetes.api.model.Pod;
import io.fabric8.kubernetes.api.model.PodBuilder;
import io.fabric8.kubernetes.api.model.PodList;
import io.fabric8.kubernetes.api.model.PodListBuilder;
import io.fabric8.kubernetes.api.model.apps.Deployment;
import io.fabric8.kubernetes.api.model.apps.DeploymentList;
import io.fabric8.kubernetes.api.model.apps.ReplicaSet;
import io.fabric8.kubernetes.api.model.apps.ReplicaSetList;
import io.fabric8.kubernetes.client.dsl.MixedOperation;
import io.fabric8.kubernetes.client.dsl.PodResource;
import io.fabric8.kubernetes.client.dsl.RollableScalableResource;
import io.fabric8.kubernetes.api.model.StatusDetails;
import io.fabric8.kubernetes.api.model.apps.DeploymentBuilder;
import io.fabric8.kubernetes.api.model.apps.ReplicaSetBuilder;
import io.fabric8.kubernetes.client.KubernetesClient;
import org.junit.jupiter.api.Test;

import java.util.ArrayDeque;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class BuiltinFlinkKubernetesRestartTest {
    private static final String HASH = "a".repeat(64);

    private static Pod pod(String uid) {
        return new PodBuilder().withNewMetadata().withName("flink-" + uid).withUid(uid)
                .addNewOwnerReference().withKind("ReplicaSet").withName("flink-rs").withUid("rs-uid").withController(true).endOwnerReference()
                .endMetadata().withNewStatus().withPhase("Running").endStatus().build();
    }

    private static class Control extends BuiltinFlinkRuntimeControl {
        final KubernetesClient client = mock(KubernetesClient.class, RETURNS_DEEP_STUBS);
        final ArrayDeque<CommandResult> replies = new ArrayDeque<>();
        int execCalls;
        final PodResource podResource = mock(PodResource.class);
        final MixedOperation<Pod, PodList, PodResource> podOps;
        @SuppressWarnings("unchecked")
        Control(int replicas) {
            super("kubernetes", "unused", "test", "app=flink", 1, new ObjectMapper());
            var rs = new ReplicaSetBuilder().withNewMetadata().withName("flink-rs").withUid("rs-uid")
                    .addNewOwnerReference().withKind("Deployment").withName("flink").withUid("deployment-uid").withController(true).endOwnerReference()
                    .endMetadata().build();
            var deployment = new DeploymentBuilder().withNewMetadata().withName("flink").withUid("deployment-uid").endMetadata()
                    .withNewSpec().withReplicas(replicas).withNewTemplate().withNewSpec()
                    .addNewContainer().withName("flink").withCommand("bash", START_SCRIPT).endContainer()
                    .endSpec().endTemplate().endSpec().build();
            MixedOperation<ReplicaSet, ReplicaSetList, RollableScalableResource<ReplicaSet>> rsOps = mock(MixedOperation.class, RETURNS_SELF);
            RollableScalableResource<ReplicaSet> rsResource = mock(RollableScalableResource.class);
            when(client.apps().replicaSets()).thenReturn(rsOps);
            when(rsOps.inNamespace("test")).thenReturn(rsOps);
            when(rsOps.withName("flink-rs")).thenReturn(rsResource);
            when(rsResource.get()).thenReturn(rs);
            MixedOperation<Deployment, DeploymentList, RollableScalableResource<Deployment>> deploymentOps = mock(MixedOperation.class, RETURNS_SELF);
            RollableScalableResource<Deployment> deploymentResource = mock(RollableScalableResource.class);
            when(client.apps().deployments()).thenReturn(deploymentOps);
            when(deploymentOps.inNamespace("test")).thenReturn(deploymentOps);
            when(deploymentOps.withName("flink")).thenReturn(deploymentResource);
            when(deploymentResource.get()).thenReturn(deployment);
            podOps = mock(MixedOperation.class, RETURNS_SELF);
            when(client.pods()).thenReturn(podOps);
            when(podOps.inNamespace("test")).thenReturn(podOps);
            when(podOps.withLabels(java.util.Map.of("app", "flink"))).thenReturn(podOps);
            when(podOps.resource(any(Pod.class))).thenReturn(podResource);
        }
        @Override KubernetesClient openKubernetesClient() { return client; }
        @Override CommandResult exec(KubernetesClient ignored, Pod pod, String script) { execCalls++; return replies.removeFirst(); }
        @Override void pause() throws InterruptedException { Thread.sleep(1100); }
        void pods(Pod old, Pod replacement) {
            when(podOps.list()).thenReturn(new PodListBuilder().withItems(old).build(), new PodListBuilder().withItems(replacement).build());
            when(podResource.delete()).thenReturn(List.of(new StatusDetails()));
        }
    }

    @Test
    void waitsForReplacementPodAndMatchingManifestBeforeSuccess() throws Exception {
        var control = new Control(1);
        var old = pod("old");
        control.pods(old, pod("new"));
        control.replies.add(new BuiltinFlinkRuntimeControl.CommandResult(0, "flink-2.2.x\n2.2.1"));
        control.replies.add(new BuiltinFlinkRuntimeControl.CommandResult(0, HASH));
        assertTrue(control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}).contains("已就绪"));
        verify(control.podResource).delete();
        assertEquals(2, control.execCalls);
        verify(control.client).close();
    }

    @Test
    void refusesNonSingletonDeploymentWithoutDeletingPod() {
        var control = new Control(2);
        var old = pod("old");
        control.pods(old, pod("new"));
        assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}));
        verify(control.podResource, never()).delete();
        assertEquals(0, control.execCalls);
    }

    @Test
    void refusesOldPodWithoutDeletingIt() {
        var control = new Control(1);
        var old = pod("old");
        control.pods(old, pod("new"));
        control.replies.add(new BuiltinFlinkRuntimeControl.CommandResult(1, ""));
        assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}));
        verify(control.podResource, never()).delete();
    }

    @Test
    void neverTreatsTheOldPodAsTheRecoveredRuntime() {
        var control = new Control(1);
        var old = pod("old");
        control.pods(old, old);
        control.replies.add(new BuiltinFlinkRuntimeControl.CommandResult(0, "flink-2.2.x\n2.2.1"));
        assertTrue(assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {})).getMessage().contains("超时"));
        assertEquals(1, control.execCalls);
    }
}
