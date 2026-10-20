package com.rayflow.server.service.submit;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.service.KubernetesResourceSpecPolicy;
import com.rayflow.server.service.RuntimeFlinkConfiguration;
import io.fabric8.kubernetes.client.utils.Serialization;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
@RequiredArgsConstructor
class K8sFlinkDeploymentManifestBuilder {

    private static final String FLINK_DEPLOYMENT_API_VERSION = "flink.apache.org/v1beta1";
    private static final String FLINK_DEPLOYMENT_KIND = "FlinkDeployment";
    private static final Pattern VERSIONED_S3_PLUGIN = Pattern.compile(
            "^(flink-s3-fs-(?:hadoop|presto))(?:-\\d[0-9A-Za-z.+_-]*)?\\.jar$");
    private static final Pattern FLINK_ARTIFACT_VERSION = Pattern.compile("^(\\d+\\.\\d+\\.\\d+(?:[-+][0-9A-Za-z.-]+)?)$");
    private static final Pattern FLINK_IMAGE_VERSION = Pattern.compile(":(\\d+\\.\\d+\\.\\d+(?:[-+][0-9A-Za-z.-]+)?)$");

    private final ObjectMapper objectMapper;
    private final RayflowArtifactProperties artifactProperties;

    String buildSession(FlinkCluster cluster, String name) {
        Map<String, Object> configuration = RuntimeFlinkConfiguration.parseRuntime(cluster.getFlinkConfig());
        RuntimeFlinkConfiguration.validateJobManagerMemory(configuration, cluster.getDefaultJobManagerMemory());
        configuration.put("taskmanager.numberOfTaskSlots", String.valueOf(cluster.getDefaultTaskSlots()));
        if (cluster.getMaxTaskManagers() != null) {
            configuration.put("slotmanager.number-of-slots.max",
                    String.valueOf(Math.multiplyExact(cluster.getMaxTaskManagers(), cluster.getDefaultTaskSlots())));
        }
        configuration.put("kubernetes.rest-service.exposed.type", serviceExposureType(cluster.getServiceExposureType()));
        configuration.put("web.submit.enable", "true");
        configuration.put("web.cancel.enable", "true");
        putIfText(configuration, "execution.checkpointing.dir", cluster.getCheckpointDir());
        putIfText(configuration, "execution.checkpointing.savepoint-dir", cluster.getSavepointDir());
        appendArtifactS3Configuration(configuration);
        Map<String, Object> spec = new LinkedHashMap<>();
        spec.put("image", cluster.getImage());
        spec.put("flinkVersion", K8sOperatorJobPolicy.operatorFlinkVersion(cluster));
        spec.put("mode", "native");
        spec.put("serviceAccount", StringUtils.hasText(cluster.getServiceAccount()) ? cluster.getServiceAccount() : "default");
        spec.put("imagePullPolicy", cluster.getImagePullPolicy());
        spec.put("flinkConfiguration", configuration);
        spec.put("jobManager", componentResourceSpec(cluster.getDefaultJobManagerMemory(), cluster.getDefaultJobManagerCpu()));
        spec.put("taskManager", componentResourceSpec(cluster.getDefaultTaskManagerMemory(), cluster.getDefaultTaskManagerCpu()));
        if (StringUtils.hasText(cluster.getPodTemplate())) {
            spec.put("podTemplate", resolveBuiltinS3PluginVersion(
                    parseYamlLikeMap(cluster.getPodTemplate(), "Pod Template YAML 解析失败"), cluster));
        }
        // Session cluster: deliberately omit spec.job and all job ownership labels.
        Map<String, Object> manifest = Map.of(
                "apiVersion", FLINK_DEPLOYMENT_API_VERSION, "kind", FLINK_DEPLOYMENT_KIND,
                "metadata", Map.of("name", name, "namespace", cluster.getNamespaceName(),
                        "labels", Map.of("app.kubernetes.io/managed-by", "rayflow",
                                "rayflow.io/runtime-id", String.valueOf(cluster.getId()),
                                "rayflow.io/tenant-id", String.valueOf(cluster.getTenantId()))),
                "spec", spec);
        try {
            return objectMapper.writeValueAsString(manifest);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session 集群配置生成失败", e);
        }
    }

    String build(
            Job job,
            FlinkCluster cluster,
            String namespace,
            String deploymentName,
            String imagePullSecretName) {
        Map<String, Object> flinkConfiguration = RuntimeFlinkConfiguration.parseRuntime(cluster.getFlinkConfig());
        flinkConfiguration.putAll(parseFlinkConfig(job.getFlinkConfig()));
        RuntimeFlinkConfiguration.validateJobManagerMemory(flinkConfiguration,
                firstText(job.getJobManagerMemory(), cluster.getDefaultJobManagerMemory(), "1024Mi"));
        if (StringUtils.hasText(job.getJobName())) {
            flinkConfiguration.put("pipeline.name", job.getJobName().trim());
        }
        K8sOperatorJobPolicy.appendJobStorageDirectories(flinkConfiguration, job, cluster);
        putIfText(flinkConfiguration, "kubernetes.rest-service.exposed.type", serviceExposureType(cluster.getServiceExposureType()));
        Integer taskSlots = firstPositive(job.getTaskSlots(), cluster.getDefaultTaskSlots(), 1);
        flinkConfiguration.putIfAbsent("taskmanager.numberOfTaskSlots", String.valueOf(taskSlots));
        appendArtifactS3Configuration(flinkConfiguration);

        Map<String, Object> spec = new LinkedHashMap<>();
        spec.put("image", job.getApplicationImage().trim());
        spec.put("flinkVersion", K8sOperatorJobPolicy.operatorFlinkVersion(cluster));
        spec.put("mode", "native");
        spec.put("serviceAccount", StringUtils.hasText(cluster.getServiceAccount()) ? cluster.getServiceAccount().trim() : "default");
        spec.put("imagePullPolicy", StringUtils.hasText(cluster.getImagePullPolicy()) ? cluster.getImagePullPolicy().trim() : "IfNotPresent");
        spec.put("flinkConfiguration", flinkConfiguration);
        spec.put("jobManager", componentResourceSpec(
                firstText(job.getJobManagerMemory(), cluster.getDefaultJobManagerMemory(), "1024Mi"),
                firstPositive(job.getJobManagerCpu(), cluster.getDefaultJobManagerCpu(), 1.0d)
        ));
        spec.put("taskManager", componentResourceSpec(
                firstText(job.getTaskManagerMemory(), cluster.getDefaultTaskManagerMemory(), "1024Mi"),
                firstPositive(job.getTaskManagerCpu(), cluster.getDefaultTaskManagerCpu(), 1.0d)
        ));
        spec.put("job", buildJobSpec(job));
        if (StringUtils.hasText(cluster.getPodTemplate())) {
            spec.put("podTemplate", resolveBuiltinS3PluginVersion(
                    parseYamlLikeMap(cluster.getPodTemplate(), "Pod Template YAML 解析失败"), cluster));
        }
        if (StringUtils.hasText(imagePullSecretName)) {
            spec.put("podTemplate", withImagePullSecret(spec.get("podTemplate"), imagePullSecretName));
        }

        Map<String, Object> doc = new LinkedHashMap<>();
        doc.put("apiVersion", FLINK_DEPLOYMENT_API_VERSION);
        doc.put("kind", FLINK_DEPLOYMENT_KIND);
        doc.put("metadata", Map.of(
                "name", deploymentName,
                "namespace", namespace,
                "labels", Map.of(
                        "app.kubernetes.io/managed-by", "rayflow",
                        "rayflow.io/job-id", String.valueOf(job.getId())
                )
        ));
        doc.put("spec", spec);
        try {
            return objectMapper.writeValueAsString(doc);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "FlinkDeployment Manifest 生成失败");
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> withImagePullSecret(Object podTemplateValue, String secretName) {
        Map<String, Object> podTemplate;
        if (podTemplateValue instanceof Map<?, ?> map) {
            podTemplate = new LinkedHashMap<>((Map<String, Object>) map);
        } else {
            podTemplate = new LinkedHashMap<>();
            podTemplate.put("apiVersion", "v1");
            podTemplate.put("kind", "Pod");
            podTemplate.put("metadata", Map.of("name", "pod-template"));
        }

        Object specValue = podTemplate.get("spec");
        Map<String, Object> podSpec = specValue instanceof Map<?, ?> map
                ? new LinkedHashMap<>((Map<String, Object>) map)
                : new LinkedHashMap<>();

        Object existingValue = podSpec.get("imagePullSecrets");
        List<Map<String, Object>> imagePullSecrets = new ArrayList<>();
        if (existingValue instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> map) {
                    imagePullSecrets.add(new LinkedHashMap<>((Map<String, Object>) map));
                }
            }
        }
        boolean exists = imagePullSecrets.stream()
                .anyMatch(item -> secretName.equals(String.valueOf(item.get("name"))));
        if (!exists) {
            imagePullSecrets.add(Map.of("name", secretName));
        }

        podSpec.put("imagePullSecrets", imagePullSecrets);
        podTemplate.put("spec", podSpec);
        return podTemplate;
    }

    private Map<String, Object> buildJobSpec(Job job) {
        Map<String, Object> jobSpec = new LinkedHashMap<>();
        jobSpec.put("jarURI", job.getJarUri().trim());
        jobSpec.put("entryClass", job.getMainClass().trim());
        jobSpec.put("parallelism", job.getParallelism() == null ? 1 : job.getParallelism());
        jobSpec.put("upgradeMode", StringUtils.hasText(job.getSavepointPath()) ? "savepoint" : "stateless");
        jobSpec.put("state", "running");
        if (StringUtils.hasText(job.getArgs())) {
            jobSpec.put("args", splitArgs(job.getArgs()));
        }
        if (StringUtils.hasText(job.getSavepointPath())) {
            jobSpec.put("initialSavepointPath", job.getSavepointPath().trim());
        }
        return jobSpec;
    }

    private void appendArtifactS3Configuration(Map<String, Object> flinkConfiguration) {
        RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
        if (s3 == null || !StringUtils.hasText(s3.k8sEndpoint())) {
            return;
        }
        putIfAbsentText(flinkConfiguration, "s3.endpoint", s3.k8sEndpoint());
        putIfAbsentText(flinkConfiguration, "s3.access-key", s3.accessKey());
        putIfAbsentText(flinkConfiguration, "s3.secret-key", s3.secretKey());
        putIfAbsentText(flinkConfiguration, "s3.region", s3.region());
        flinkConfiguration.putIfAbsent("s3.path.style.access", String.valueOf(s3.pathStyle()));
    }

    private Map<String, Object> parseFlinkConfig(String flinkConfig) {
        if (!StringUtils.hasText(flinkConfig)) {
            return new LinkedHashMap<>();
        }
        try {
            return new LinkedHashMap<>(objectMapper.readValue(flinkConfig, new TypeReference<Map<String, Object>>() {}));
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 配置 JSON 解析失败: " + e.getMessage());
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> parseYamlLikeMap(String value, String errorMessage) {
        try {
            Object parsed = Serialization.unmarshal(
                    new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8)),
                    new TypeReference<Map<String, Object>>() {}
            );
            if (parsed instanceof Map<?, ?> map) {
                return (Map<String, Object>) map;
            }
            throw new IllegalArgumentException("内容不是 YAML 对象");
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), errorMessage + ": " + e.getMessage());
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> resolveBuiltinS3PluginVersion(Map<String, Object> podTemplate, FlinkCluster cluster) {
        String version = flinkArtifactVersion(cluster);
        if (!StringUtils.hasText(version)) {
            return podTemplate;
        }
        Object podSpecValue = podTemplate.get("spec");
        if (!(podSpecValue instanceof Map<?, ?> podSpecMap)
                || !(podSpecMap.get("containers") instanceof List<?> containers)) return podTemplate;

        for (Object containerValue : containers) {
            if (!(containerValue instanceof Map<?, ?> containerMap)
                    || !"flink-main-container".equals(String.valueOf(containerMap.get("name")))
                    || !(containerMap.get("env") instanceof List<?> env)) continue;
            for (Object envValue : env) {
                if (envValue instanceof Map<?, ?> envMap
                        && "ENABLE_BUILT_IN_PLUGINS".equals(String.valueOf(envMap.get("name")))
                        && envMap.get("value") instanceof String pluginList) {
                    ((Map<String, Object>) envMap).put("value", resolveS3PluginNames(pluginList, version));
                }
            }
        }
        return podTemplate;
    }

    private String resolveS3PluginNames(String pluginList, String version) {
        String[] plugins = pluginList.split(";", -1);
        for (int index = 0; index < plugins.length; index++) {
            String plugin = plugins[index].trim();
            if (plugin.isEmpty()) continue;
            if (plugin.contains("${FLINK_VERSION}")) {
                plugins[index] = plugin.replace("${FLINK_VERSION}", version);
                continue;
            }
            Matcher matcher = VERSIONED_S3_PLUGIN.matcher(plugin);
            if (matcher.matches()) {
                plugins[index] = matcher.group(1) + "-" + version + ".jar";
            }
        }
        return String.join(";", plugins);
    }

    private String flinkArtifactVersion(FlinkCluster cluster) {
        String configuredVersion = cluster.getFlinkVersion();
        Matcher matcher = FLINK_ARTIFACT_VERSION.matcher(StringUtils.hasText(configuredVersion)
                ? configuredVersion.trim() : "");
        if (!matcher.matches() && StringUtils.hasText(cluster.getImage())) {
            matcher = FLINK_IMAGE_VERSION.matcher(cluster.getImage().trim());
            if (matcher.find()) return matcher.group(1);
        }
        return matcher.matches() ? matcher.group(1) : null;
    }

    private static void putIfText(Map<String, Object> map, String key, String value) {
        if (StringUtils.hasText(value) && !map.containsKey(key)) {
            map.put(key, value.trim());
        }
    }

    private static void putIfAbsentText(Map<String, Object> map, String key, String value) {
        if (StringUtils.hasText(value)) {
            map.putIfAbsent(key, value.trim());
        }
    }

    private static String serviceExposureType(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return switch (value.trim().toUpperCase(Locale.ROOT)) {
            case "CLUSTER_IP" -> "ClusterIP";
            case "NODE_PORT" -> "NodePort";
            case "LOAD_BALANCER" -> "LoadBalancer";
            default -> null;
        };
    }

    private static Map<String, Object> componentResourceSpec(String memory, Double cpu) {
        return Map.of("resource", Map.of(
                "memory", kubernetesMemoryQuantity(memory),
                "cpu", firstPositive(cpu, 1.0d)
        ));
    }

    private static String kubernetesMemoryQuantity(String memory) {
        return KubernetesResourceSpecPolicy.memoryQuantityOrDefault(memory, "1024Mi", "K8s 运行资源内存");
    }

    private static Integer firstPositive(Integer... values) {
        for (Integer value : values) {
            if (value != null && value > 0) {
                return value;
            }
        }
        return null;
    }

    private static Double firstPositive(Double... values) {
        for (Double value : values) {
            if (value != null && value > 0) {
                return value;
            }
        }
        return null;
    }

    private static String firstText(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value.trim();
            }
        }
        return null;
    }

    static String[] splitArgs(String args) {
        String trimmed = args == null ? "" : args.trim();
        if (trimmed.isEmpty()) {
            return new String[0];
        }

        List<String> tokens = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        char quote = 0;
        boolean escaping = false;
        for (int i = 0; i < trimmed.length(); i++) {
            char ch = trimmed.charAt(i);
            if (escaping) {
                current.append(ch);
                escaping = false;
                continue;
            }
            if (ch == '\\') {
                escaping = true;
                continue;
            }
            if (quote != 0) {
                if (ch == quote) {
                    quote = 0;
                } else {
                    current.append(ch);
                }
                continue;
            }
            if (ch == '\'' || ch == '"') {
                quote = ch;
                continue;
            }
            if (Character.isWhitespace(ch)) {
                if (current.length() > 0) {
                    tokens.add(current.toString());
                    current.setLength(0);
                }
                continue;
            }
            current.append(ch);
        }
        if (escaping) {
            current.append('\\');
        }
        if (quote != 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "启动参数引号未闭合");
        }
        if (current.length() > 0) {
            tokens.add(current.toString());
        }
        return tokens.toArray(new String[0]);
    }
}
