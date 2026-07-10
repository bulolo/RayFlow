package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import org.springframework.util.StringUtils;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

public final class K8sOperatorJobPolicy {

    private static final Pattern INVALID_NAME_CHARS = Pattern.compile("[^a-z0-9-]+");

    private K8sOperatorJobPolicy() {
    }

    public static String deploymentName(FlinkJob job) {
        String base = INVALID_NAME_CHARS.matcher(job.getJobName().toLowerCase(Locale.ROOT)).replaceAll("-");
        base = base.replaceAll("^-+", "").replaceAll("-+$", "");
        if (!StringUtils.hasText(base)) {
            base = "rayflow-job";
        }
        String suffix = "-j" + job.getId()
                + (job.getCurrentExecutionId() == null ? "" : "-e" + job.getCurrentExecutionId());
        int maxBaseLength = Math.max(1, 63 - suffix.length());
        if (base.length() > maxBaseLength) {
            base = base.substring(0, maxBaseLength).replaceAll("-+$", "");
        }
        return base + suffix;
    }

    public static boolean deploymentNameBelongsToJob(String deploymentName, Long jobId) {
        return StringUtils.hasText(deploymentName)
                && jobId != null
                && Pattern.compile(".*-j" + Pattern.quote(String.valueOf(jobId)) + "(?:-e\\d+)?$")
                        .matcher(deploymentName)
                        .matches();
    }

    public static String operatorFlinkVersion(FlinkCluster cluster) {
        String version = firstText(cluster.getFlinkVersion(), cluster.getImage());
        if (!StringUtils.hasText(version)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 运行时缺少 Flink 版本");
        }
        java.util.regex.Matcher matcher = Pattern.compile("(?:^|:)(\\d+)\\.(\\d+)").matcher(version);
        if (!matcher.find()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "无法识别 K8s Application Flink 版本: " + version);
        }
        return "v" + matcher.group(1) + "_" + matcher.group(2);
    }

    public static void appendJobStorageDirectories(
            Map<String, Object> configuration,
            FlinkJob job,
            FlinkCluster cluster) {
        putJobStorageDirectory(
                configuration,
                "execution.checkpointing.dir",
                "state.checkpoints.dir",
                cluster == null ? null : cluster.getCheckpointDir(),
                job);
        putJobStorageDirectory(
                configuration,
                "execution.checkpointing.savepoint-dir",
                "state.savepoints.dir",
                cluster == null ? null : cluster.getSavepointDir(),
                job);
    }

    public static String jobStorageDirectory(String baseDirectory, FlinkJob job) {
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

    public static String mapStatus(String jobState, String lifecycleState, String jobManagerDeploymentStatus, String error) {
        if (StringUtils.hasText(jobState)) {
            String normalizedJobState = jobState.trim().toUpperCase(Locale.ROOT);
            switch (normalizedJobState) {
                case "FINISHED":
                    return "FINISHED";
                case "FAILED", "FAILING", "ERROR":
                    return "FAILED";
                case "CANCELED", "CANCELLING":
                    return "CANCELED";
                default:
                    break;
            }
        }
        String state = firstText(jobState, lifecycleState, jobManagerDeploymentStatus);
        if (isFatalOperatorError(error) || isFailedState(lifecycleState) || isFailedState(jobManagerDeploymentStatus)) {
            return "FAILED";
        }
        if (!StringUtils.hasText(state)) {
            return "SUBMITTING";
        }
        return switch (state.trim().toUpperCase(Locale.ROOT)) {
            case "RUNNING", "DEPLOYED", "DEPLOYED_NOT_READY", "STABLE", "RECONCILING", "INITIALIZING", "CREATED" -> "RUNNING";
            case "FINISHED" -> "FINISHED";
            case "FAILED", "FAILING", "ERROR" -> "FAILED";
            case "CANCELED", "CANCELLING" -> "CANCELED";
            case "SUSPENDED" -> "SUSPENDED";
            default -> "RUNNING";
        };
    }

    private static void putJobStorageDirectory(
            Map<String, Object> configuration,
            String currentKey,
            String legacyKey,
            String baseDirectory,
            FlinkJob job) {
        if (configuration.containsKey(currentKey) || configuration.containsKey(legacyKey)) {
            return;
        }
        String directory = jobStorageDirectory(baseDirectory, job);
        if (StringUtils.hasText(directory)) {
            configuration.put(currentKey, directory);
        }
    }

    private static boolean isFailedState(String state) {
        return StringUtils.hasText(state)
                && switch (state.trim().toUpperCase(Locale.ROOT)) {
                    case "FAILED", "FAILING", "ERROR", "DEPLOYMENT_FAILED" -> true;
                    default -> false;
                };
    }

    private static boolean isFatalOperatorError(String error) {
        if (!StringUtils.hasText(error)) {
            return false;
        }
        String normalized = error.toUpperCase(Locale.ROOT);
        return normalized.contains("VALIDATIONEXCEPTION")
                || normalized.contains("ERRIMAGEPULL")
                || normalized.contains("IMAGEPULLBACKOFF")
                || normalized.contains("CRASHLOOPBACKOFF")
                || normalized.contains("NO MATCH FOR PLATFORM")
                || normalized.contains("FAILED TO PULL")
                || normalized.contains("BACK-OFF")
                || normalized.contains("CLASSNOTFOUNDEXCEPTION")
                || normalized.contains("NOCLASSDEFFOUNDERROR");
    }

    private static String firstText(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value;
            }
        }
        return null;
    }
}
