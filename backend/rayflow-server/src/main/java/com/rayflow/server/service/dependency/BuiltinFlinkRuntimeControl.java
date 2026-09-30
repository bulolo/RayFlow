package com.rayflow.server.service.dependency;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.fabric8.kubernetes.api.model.Pod;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.KubernetesClientBuilder;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/** Lifecycle control for the configured singleton; success includes health and manifest checks. */
@Service
public class BuiltinFlinkRuntimeControl {
    static final String START_SCRIPT = "/opt/flink/bin/rayflow-standalone.sh";
    static final String PREFLIGHT = """
            set -eu
            test -n "${RAYFLOW_ARTIFACT_S3_ENDPOINT:-}" && test -n "${RAYFLOW_ARTIFACT_S3_BUCKET:-}"
            test -n "${RAYFLOW_ARTIFACT_S3_ACCESS_KEY:-}" && test -n "${RAYFLOW_ARTIFACT_S3_SECRET_KEY:-}"
            grep -q '^# RAYFLOW_RUNTIME_RESTART_PROTOCOL=1$' /opt/flink/bin/rayflow-standalone.sh
            profile="${RAYFLOW_FLINK_DEPENDENCY_PROFILE:-flink-2.2.x}"
            [ "$profile" != flink-2.2.1 ] || profile=flink-2.2.x
            version="${RAYFLOW_FLINK_VERSION:-}"
            if [ -z "$version" ]; then
              for dist in "${FLINK_HOME:-/opt/flink}"/lib/flink-dist-*.jar; do
                [ -f "$dist" ] || continue
                version="${dist##*/flink-dist-}"
                version="${version%.jar}"
                break
              done
            fi
            printf '%s\\n%s' "$profile" "$version"
            """;
    static final String PROBE = """
            set -eu
            curl --silent --fail --max-time 5 http://localhost:8081/overview >/dev/null
            curl --silent --fail --max-time 5 http://localhost:8083/v1/info >/dev/null
            manifest="${RAYFLOW_RUNTIME_LIB_DIR:-${FLINK_HOME:-/opt/flink}/lib/rayflow}/.manifest.tsv"
            if [ ! -s "$manifest" ]; then
              printf '%s' RAYFLOW_RUNTIME_MANIFEST_MISSING
              exit 42
            fi
            checksum="$(sha256sum "$manifest")"
            printf '%s' "${checksum%% *}"
            """;
    private final String mode;
    private final String dockerContainer;
    private final String namespace;
    private final Map<String, String> podLabels;
    private final ObjectMapper json;
    private final Duration readyTimeout;

    public BuiltinFlinkRuntimeControl(
            @Value("${RAYFLOW_BUILTIN_FLINK_RESTART_MODE:docker}") String mode,
            @Value("${RAYFLOW_BUILTIN_FLINK_CONTAINER_NAME:rayflow_flink}") String dockerContainer,
            @Value("${RAYFLOW_BUILTIN_FLINK_K8S_NAMESPACE:default}") String namespace,
            @Value("${RAYFLOW_BUILTIN_FLINK_K8S_POD_LABELS:app.kubernetes.io/component=flink}") String labels,
            @Value("${RAYFLOW_BUILTIN_FLINK_READY_TIMEOUT_SECONDS:600}") long readyTimeoutSeconds,
            ObjectMapper json) {
        this.mode = mode;
        this.dockerContainer = dockerContainer;
        this.namespace = namespace;
        this.podLabels = parseLabels(labels);
        this.readyTimeout = Duration.ofSeconds(Math.max(1, readyTimeoutSeconds));
        this.json = json;
    }

    public String restart(String profileId, String manifestHash, String minimumVersion, Consumer<String> progress) throws Exception {
        if (!profileId.matches("flink-[0-9]+\\.[0-9]+\\.x") || !manifestHash.matches("[a-f0-9]{64}"))
            throw new IllegalArgumentException("重启目标版本或清单校验值不合法");
        progress.accept("正在检查内置运行时目标与 S3 清单加载能力");
        if ("docker".equals(mode)) return restartDocker(profileId, manifestHash, minimumVersion, progress);
        if ("kubernetes".equals(mode)) return restartKubernetes(profileId, manifestHash, minimumVersion, progress);
        throw new IllegalStateException("当前部署未启用内置 Flink 重启方式");
    }

    private String restartDocker(String profileId, String manifestHash, String minimumVersion, Consumer<String> progress) throws Exception {
        if (!dockerContainer.matches("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}")) throw new IllegalStateException("内置 Flink 容器名不合法");
        // Inspect only non-secret fields, and pin all later operations to the immutable container ID.
        var result = command(List.of("docker", "inspect", "--format",
                "{{json .Id}} {{json .Config.Labels}} {{json .Config.Cmd}} {{json .State.Running}}", dockerContainer), 15);
        if (result.exitCode() != 0) throw new IllegalStateException("无法检查内置 Flink 容器，请检查 Docker 连接与容器配置；未执行重启");
        var values = json.readerFor(JsonNode.class).<JsonNode>readValues(result.output());
        JsonNode id = values.nextValue();
        JsonNode labels = values.nextValue();
        JsonNode cmd = values.nextValue();
        JsonNode running = values.nextValue();
        if (!"flink".equals(labels.path("com.docker.compose.service").asText()) || !containsScript(cmd) || !running.asBoolean())
            throw new IllegalStateException("目标不是运行中的 Compose 内置 Flink 服务；未执行重启");
        String containerId = id.asText();
        if (!containerId.matches("[a-f0-9]{64}")) throw new IllegalStateException("Docker 返回的容器标识不合法");
        requirePreflight(command(List.of("docker", "exec", containerId, "sh", "-c", PREFLIGHT), 15), profileId, minimumVersion);
        progress.accept("目标检查通过，正在重启内置 Flink；作业恢复需另行确认");
        if (command(List.of("docker", "restart", containerId), 45).exitCode() != 0)
            throw new IllegalStateException("Docker 重启失败，请检查容器状态；未确认运行时恢复");
        long deadline = System.nanoTime() + readyTimeout.toNanos();
        String waiting = "等待 Flink REST、SQL Gateway 恢复并核对启动清单";
        while (System.nanoTime() < deadline) {
            progress.accept(waiting);
            var probe = command(List.of("docker", "exec", containerId, "sh", "-c", PROBE), 15);
            if (probe.exitCode() == 0 && manifestHash.equals(probe.output().trim())) return success(profileId);
            if (isMissingRuntimeManifest(probe)) throw missingRuntimeManifest();
            waiting = probe.exitCode() == 0 ? "运行时已响应，但安装的清单与本次目标不一致，继续等待" : "等待 Flink REST、SQL Gateway 与依赖安装完成";
            pause();
        }
        throw new IllegalStateException("重启后就绪检查超时：" + waiting + "；不代表作业已恢复，请检查内置 Flink 日志");
    }

    private String restartKubernetes(String profileId, String manifestHash, String minimumVersion, Consumer<String> progress) throws Exception {
        try (var client = openKubernetesClient()) {
            var pods = client.pods().inNamespace(namespace).withLabels(podLabels).list().getItems();
            if (pods.size() != 1) throw new IllegalStateException("未找到唯一的内置 Flink Pod；未执行重启");
            Pod pod = pods.get(0);
            String owner = replicaSetOwner(pod);
            var replicaSet = client.apps().replicaSets().inNamespace(namespace).withName(owner).get();
            if (replicaSet == null || pod.getMetadata().getOwnerReferences().stream().noneMatch(ref ->
                    Boolean.TRUE.equals(ref.getController()) && replicaSet.getMetadata().getUid().equals(ref.getUid())))
                throw new IllegalStateException("Pod 控制器标识与 ReplicaSet 不一致；未执行重启");
            var deploymentRef = replicaSet.getMetadata().getOwnerReferences().stream()
                    .filter(ref -> "Deployment".equals(ref.getKind()) && Boolean.TRUE.equals(ref.getController())).findFirst().orElse(null);
            var deployment = deploymentRef == null ? null : client.apps().deployments().inNamespace(namespace).withName(deploymentRef.getName()).get();
            if (deployment == null || !deployment.getMetadata().getUid().equals(deploymentRef.getUid())
                    || !Integer.valueOf(1).equals(deployment.getSpec().getReplicas())
                    || deployment.getSpec().getTemplate().getSpec().getContainers().stream().noneMatch(c -> "flink".equals(c.getName()) && c.getCommand() != null && c.getCommand().contains(START_SCRIPT)))
                throw new IllegalStateException("目标不属于单副本内置 Flink Deployment；未执行重启");
            requirePreflight(exec(client, pod, PREFLIGHT), profileId, minimumVersion);
            progress.accept("目标检查通过，正在重建内置 Flink Pod；作业恢复需另行确认");
            if (client.pods().inNamespace(namespace).resource(pod).delete().isEmpty()) throw new IllegalStateException("内置 Flink Pod 删除失败");
            long deadline = System.nanoTime() + readyTimeout.toNanos();
            while (System.nanoTime() < deadline) {
                progress.accept("等待替代 Pod、Flink REST、SQL Gateway 与目标清单就绪");
                var replacements = client.pods().inNamespace(namespace).withLabels(podLabels).list().getItems().stream()
                        .filter(p -> p.getMetadata().getDeletionTimestamp() == null && !p.getMetadata().getUid().equals(pod.getMetadata().getUid()))
                        .filter(p -> p.getMetadata().getOwnerReferences().stream().anyMatch(ref -> replicaSet.getMetadata().getUid().equals(ref.getUid())))
                        .filter(p -> p.getStatus() != null && "Running".equals(p.getStatus().getPhase())).toList();
                if (replacements.size() == 1) {
                    try {
                        var probe = exec(client, replacements.get(0), PROBE);
                        if (probe.exitCode() == 0 && manifestHash.equals(probe.output().trim())) return success(profileId);
                        if (isMissingRuntimeManifest(probe)) throw missingRuntimeManifest();
                    } catch (InterruptedException e) {
                        throw e;
                    } catch (Exception e) {
                        // A Running Pod may still be starting its container/exec endpoint.
                        progress.accept("替代 Pod 尚不能完成就绪检查，继续等待");
                    }
                }
                pause();
            }
            throw new IllegalStateException("重建后就绪检查超时；请检查 Pod、Flink/SQL Gateway 日志与启动清单，作业恢复需另行确认");
        }
    }

    private static String replicaSetOwner(Pod pod) {
        return pod.getMetadata().getOwnerReferences().stream()
                .filter(ref -> "ReplicaSet".equals(ref.getKind()) && Boolean.TRUE.equals(ref.getController()))
                .map(ref -> ref.getName()).findFirst().orElseThrow(() -> new IllegalStateException("内置 Flink Pod 没有 ReplicaSet 控制器；未执行重启"));
    }

    KubernetesClient openKubernetesClient() { return new KubernetesClientBuilder().build(); }

    CommandResult exec(KubernetesClient client, Pod pod, String script) throws Exception {
        var output = new ByteArrayOutputStream();
        try (var watch = client.pods().inNamespace(namespace).withName(pod.getMetadata().getName()).inContainer("flink")
                .writingOutput(output).writingError(java.io.OutputStream.nullOutputStream()).exec("sh", "-c", script)) {
            return new CommandResult(watch.exitCode().get(15, TimeUnit.SECONDS), output.toString(StandardCharsets.UTF_8));
        }
    }

    static void requirePreflight(CommandResult result, String profileId, String minimumVersion) {
        if (result.exitCode() != 0) throw new IllegalStateException("容器未配置完整 S3 加载环境或启动脚本不支持就绪确认；请先升级/重建内置运行时，不能仅重启旧容器。本次未执行重启");
        String[] actual = result.output().trim().split("\\s+");
        if (actual.length != 2 || !profileId.equals(actual[0])) throw new IllegalStateException("内置运行时版本线与所选清单不一致；未执行重启");
        String versionLine = profileId.substring(6, profileId.length() - 1);
        if (!actual[1].startsWith(versionLine) || compareVersions(actual[1], minimumVersion) < 0)
            throw new IllegalStateException("内置 Flink 镜像版本低于清单要求或版本线不符；请先升级运行时，本次未执行重启");
    }

    static int compareVersions(String actual, String minimum) {
        if (!actual.matches("[0-9]+\\.[0-9]+\\.[0-9]+") || !minimum.matches("[0-9]+\\.[0-9]+\\.[0-9]+"))
            throw new IllegalStateException("无法确认内置 Flink 镜像版本；未执行重启");
        String[] left = actual.split("\\.");
        String[] right = minimum.split("\\.");
        for (int i = 0; i < 3; i++) {
            int result = new java.math.BigInteger(left[i]).compareTo(new java.math.BigInteger(right[i]));
            if (result != 0) return result;
        }
        return 0;
    }

    private boolean containsScript(JsonNode cmd) {
        for (JsonNode value : cmd) if (START_SCRIPT.equals(value.asText())) return true;
        return false;
    }

    private static boolean isMissingRuntimeManifest(CommandResult result) {
        return result.exitCode() == 42 && "RAYFLOW_RUNTIME_MANIFEST_MISSING".equals(result.output().trim());
    }

    private static IllegalStateException missingRuntimeManifest() {
        return new IllegalStateException("内置 Flink 与 SQL Gateway 已恢复，但容器没有安装 S3 启动清单，仍在使用本地依赖；需升级或重建容器并配置 S3 加载后才能生效");
    }

    private static String success(String profileId) {
        String versionLine = profileId.substring("flink-".length(), profileId.length() - ".x".length());
        return "内置 Flink 与 SQL Gateway 已就绪，内置运行时已加载并校验 Flink " + versionLine
                + ".x 当前发布的共享依赖；运行作业的恢复状态请另行检查";
    }

    record CommandResult(int exitCode, String output) { }

    // Command arguments never contain credentials; captured output is not returned as a user error.
    CommandResult command(List<String> command, int timeoutSeconds) throws Exception {
        var output = Files.createTempFile("rayflow-runtime-control-", ".log");
        Process process = null;
        try {
            process = new ProcessBuilder(command).redirectErrorStream(true).redirectOutput(output.toFile()).start();
            if (!process.waitFor(timeoutSeconds, TimeUnit.SECONDS)) throw new IllegalStateException("容器控制命令超时，请检查运行时实际状态");
            try (var input = Files.newInputStream(output)) {
                return new CommandResult(process.exitValue(), new String(input.readNBytes(65536), StandardCharsets.UTF_8));
            }
        } finally {
            if (process != null && process.isAlive()) process.destroyForcibly();
            Files.deleteIfExists(output);
        }
    }

    void pause() throws InterruptedException { Thread.sleep(2000); }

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
