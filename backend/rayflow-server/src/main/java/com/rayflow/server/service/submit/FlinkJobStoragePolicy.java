package com.rayflow.server.service.submit;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.service.FlinkK8sMode;
import com.rayflow.server.service.RuntimeFlinkConfiguration;
import org.springframework.util.StringUtils;

import java.text.Normalizer;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** Shared per-job checkpoint and savepoint directory policy. */
public final class FlinkJobStoragePolicy {

    private FlinkJobStoragePolicy() {
    }

    public static void appendJobStorageDirectories(
            Map<String, Object> configuration,
            Job job,
            FlinkCluster cluster) {
        putJobStorageDirectory(
                configuration,
                "execution.checkpointing.dir",
                cluster == null ? null : cluster.getCheckpointDir(),
                job);
        putJobStorageDirectory(
                configuration,
                "execution.checkpointing.savepoint-dir",
                cluster == null ? null : cluster.getSavepointDir(),
                job);
    }

    /**
     * Adds per-job paths for a K8s Session submission unless either the cluster
     * or the job explicitly configures that path.
     */
    public static void appendK8sSessionStorageDirectories(
            Map<String, Object> jobConfiguration,
            Job job,
            FlinkCluster cluster) {
        if (!FlinkK8sMode.isSession(cluster)) {
            return;
        }

        Map<String, Object> clusterConfiguration = RuntimeFlinkConfiguration.parseRuntime(cluster.getFlinkConfig());
        Map<String, Object> effectiveConfiguration = new LinkedHashMap<>(clusterConfiguration);
        effectiveConfiguration.putAll(jobConfiguration);
        appendJobStorageDirectories(effectiveConfiguration, job, cluster);

        copyGeneratedDirectory(jobConfiguration, clusterConfiguration, effectiveConfiguration,
                "execution.checkpointing.dir");
        copyGeneratedDirectory(jobConfiguration, clusterConfiguration, effectiveConfiguration,
                "execution.checkpointing.savepoint-dir");
    }

    public static String jobStorageDirectory(String baseDirectory, Job job) {
        if (!StringUtils.hasText(baseDirectory) || job == null) {
            return null;
        }
        String normalizedName = Normalizer.normalize(
                        StringUtils.hasText(job.getJobName()) ? job.getJobName() : "rayflow-job",
                        Normalizer.Form.NFKC)
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N}._-]+", "-")
                .replaceAll("-+", "-")
                .replaceAll("^[.-]+|[.-]+$", "");
        if (!StringUtils.hasText(normalizedName)) {
            normalizedName = "rayflow-job";
        }
        if (normalizedName.length() > 80) {
            normalizedName = normalizedName.substring(0, 80).replaceAll("[.-]+$", "");
        }
        String jobDirectory = normalizedName + "-j" + (job.getId() == null ? "unknown" : job.getId());
        return baseDirectory.trim().replaceAll("/+$", "") + "/" + jobDirectory;
    }

    private static void copyGeneratedDirectory(
            Map<String, Object> jobConfiguration,
            Map<String, Object> clusterConfiguration,
            Map<String, Object> effectiveConfiguration,
            String key) {
        if (!jobConfiguration.containsKey(key)
                && !clusterConfiguration.containsKey(key)
                && effectiveConfiguration.containsKey(key)) {
            jobConfiguration.put(key, effectiveConfiguration.get(key));
        }
    }

    private static void putJobStorageDirectory(
            Map<String, Object> configuration,
            String currentKey,
            String baseDirectory,
            Job job) {
        if (configuration.containsKey(currentKey)) {
            return;
        }
        String directory = jobStorageDirectory(baseDirectory, job);
        if (StringUtils.hasText(directory)) {
            configuration.put(currentKey, directory);
        }
    }
}
