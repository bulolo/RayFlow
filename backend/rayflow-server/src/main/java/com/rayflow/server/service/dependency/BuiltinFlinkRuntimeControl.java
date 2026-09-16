package com.rayflow.server.service.dependency;

import io.fabric8.kubernetes.api.model.Pod;
import io.fabric8.kubernetes.client.KubernetesClientBuilder;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/** Direct lifecycle control for the platform's own Flink runtime. */
@Service
public class BuiltinFlinkRuntimeControl {
    private final String mode;
    private final String dockerContainer;
    private final String namespace;
    private final Map<String, String> podLabels;

    public BuiltinFlinkRuntimeControl(
            @Value("${RAYFLOW_BUILTIN_FLINK_RESTART_MODE:docker}") String mode,
            @Value("${RAYFLOW_BUILTIN_FLINK_CONTAINER_NAME:rayflow_flink}") String dockerContainer,
            @Value("${RAYFLOW_BUILTIN_FLINK_K8S_NAMESPACE:default}") String namespace,
            @Value("${RAYFLOW_BUILTIN_FLINK_K8S_POD_LABELS:app.kubernetes.io/component=flink}") String labels) {
        this.mode = mode;
        this.dockerContainer = dockerContainer;
        this.namespace = namespace;
        this.podLabels = parseLabels(labels);
    }

    public String restart() throws Exception {
        if ("docker".equals(mode)) return restartDocker();
        if ("kubernetes".equals(mode)) return restartKubernetes();
        if ("disabled".equals(mode)) throw new IllegalStateException("当前部署未启用平台内置 Flink，无法重启");
        throw new IllegalStateException("未配置内置 Flink 重启方式");
    }

    private String restartDocker() throws IOException, InterruptedException {
        if (!dockerContainer.matches("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}")) throw new IllegalStateException("内置 Flink 容器名不合法");
        Process process = new ProcessBuilder("docker", "restart", dockerContainer).redirectErrorStream(true).start();
        if (!process.waitFor(45, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            throw new IllegalStateException("内置 Flink 重启超时");
        }
        if (process.exitValue() != 0) throw new IllegalStateException("内置 Flink 重启失败");
        return "已通过 Docker 重启内置 Flink";
    }

    private String restartKubernetes() {
        try (var client = new KubernetesClientBuilder().build()) {
            var pods = client.pods().inNamespace(namespace).withLabels(podLabels).list().getItems();
            if (pods.size() != 1) throw new IllegalStateException("未找到唯一的内置 Flink Pod");
            Pod pod = pods.get(0);
            if (client.pods().inNamespace(namespace).withName(pod.getMetadata().getName()).delete().isEmpty()) {
                throw new IllegalStateException("内置 Flink Pod 删除失败");
            }
            return "已删除内置 Flink Pod，Deployment 正在重建";
        }
    }

    private static Map<String, String> parseLabels(String value) {
        var labels = new java.util.LinkedHashMap<String, String>();
        for (String part : value.split(",")) {
            String[] pair = part.trim().split("=", 2);
            if (pair.length != 2 || pair[0].isBlank() || pair[1].isBlank()) throw new IllegalArgumentException("内置 Flink Pod 标签不合法");
            labels.put(pair[0], pair[1]);
        }
        return Map.copyOf(labels);
    }
}
