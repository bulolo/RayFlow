package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.service.submit.S3JarResolver;
import com.rayflow.server.service.submit.SqlRunnerJarResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * K8s SQL 作业镜像发布器。
 *
 * <p>原实现直接在后端容器里调用宿主机 Docker Socket（存在特权逃逸安全风险），
 * 且构建过程阻塞 HTTP 线程长达数分钟。
 *
 * <p>当前实现改为：
 * <ol>
 *   <li>将构建上下文（SQL 内容、Runner JAR、镜像仓库凭证）序列化后，
 *       通过 HTTP 提交给 {@code rayflow-worker} 容器；</li>
 *   <li>{@code worker} 容器以 Docker-in-Docker 模式独立运行 {@code docker buildx build}，
 *       不依赖宿主机 Docker Socket；</li>
 *   <li>提交接口立即返回 {@code taskId}，由 {@link ImageBuildTaskPoller} 后台轮询更新版本状态。</li>
 * </ol>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobImagePublisher {

    public static final String SQL_RUNNER_JAR_URI = "local:///opt/rayflow/usrlib/rayflow-flink-sql-runner.jar";
    public static final String JOB_JAR_URI = "local:///opt/rayflow/usrlib/job.jar";
    public static final String SQL_FILE_PATH = "/opt/rayflow/jobs/job.sql";

    private final ImageRegistryConfigService imageRegistryConfigService;
    private final SqlRunnerJarResolver sqlRunnerJarResolver;
    private final S3JarResolver s3JarResolver;
    private final FlinkJarResourceService flinkJarResourceService;
    private final ImageBuildWorkerClient workerClient;
    private final FlinkClusterService flinkClusterService;

    @Value("${rayflow.flink.builtin-runtime.image:flink:2.2.1}")
    private String defaultFlinkImage;

    @Value("${rayflow.image-publish.proxy:}")
    private String buildProxy;

    public boolean supports(FlinkJob job) {
        return ("SQL".equalsIgnoreCase(job.getJobType()) || "JAR".equalsIgnoreCase(job.getJobType()))
                && ("K8S_APPLICATION".equalsIgnoreCase(job.getSubmitType())
                || "k8s-application".equalsIgnoreCase(job.getExecutionMode()));
    }

    /**
     * 提交镜像构建任务给 worker 服务，立即返回 taskId（非阻塞）。
     *
     * @return taskId（非 K8s 作业时返回 {@code null}）
     */
    public String submitBuild(FlinkJob job, int versionNo) {
        if (!supports(job)) {
            return null;
        }
        if ("SQL".equalsIgnoreCase(job.getJobType()) && !StringUtils.hasText(job.getContent())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s SQL 作业内容不能为空，无法发布镜像");
        }
        if ("JAR".equalsIgnoreCase(job.getJobType()) && !StringUtils.hasText(job.getJarUri())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s JAR 作业必须先选择主 JAR 资源");
        }
        if ("JAR".equalsIgnoreCase(job.getJobType()) && !StringUtils.hasText(job.getMainClass())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s JAR 作业必须配置入口类 Main Class");
        }

        ImageRegistryConfigService.RegistryCredential registry =
                imageRegistryConfigService.requireEnabledCredential(job.getTenantId());

        String runnerJarBase64 = "SQL".equalsIgnoreCase(job.getJobType()) ? encodeFile(sqlRunnerJarResolver.resolve(), "读取 SQL Runner JAR 失败") : "";
        String mainJarBase64 = "JAR".equalsIgnoreCase(job.getJobType()) ? encodeS3Jar(job.getJarUri()) : "";
        Map<String, String> dependencyJarsBase64 = "JAR".equalsIgnoreCase(job.getJobType())
                ? encodeDependencyJars(job)
                : Map.of();

        boolean insecure = registry.registryUrl().toLowerCase(Locale.ROOT).startsWith("http://");

        String taskId = UUID.randomUUID().toString();

        ImageBuildWorkerClient.BuildPayload payload = new ImageBuildWorkerClient.BuildPayload(
                taskId,
                registry.registryUrl(),
                registry.registryAuthority(),
                registry.namespaceName(),
                registry.username(),
                registry.password(),
                job.getJobType(),
                job.getContent(),
                job.getJobName(),
                versionNo,
                resolveFlinkBaseImage(job),
                runnerJarBase64,
                mainJarBase64,
                dependencyJarsBase64,
                insecure,
                buildProxy
        );

        String returnedTaskId = workerClient.submitBuild(payload);
        log.info("[image-publisher] submitted async build: job={} versionNo={} taskId={}", job.getJobName(), versionNo, returnedTaskId);
        return returnedTaskId;
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private String encodeFile(File jarFile, String message) {
        try {
            byte[] bytes = Files.readAllBytes(jarFile.toPath());
            return Base64.getEncoder().encodeToString(bytes);
        } catch (IOException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    message + ": " + e.getMessage(), e);
        }
    }

    private String encodeS3Jar(String jarUri) {
        Path tempFile = s3JarResolver.downloadToTempFile(jarUri);
        try {
            return encodeFile(tempFile.toFile(), "读取 JAR 资源失败");
        } finally {
            try {
                Files.deleteIfExists(tempFile);
            } catch (IOException e) {
                log.warn("Failed to delete temp jar file: {}", tempFile);
            }
        }
    }

    private Map<String, String> encodeDependencyJars(FlinkJob job) {
        List<String> jarUris = flinkJarResourceService.resolveActiveStorageUrisForTenant(job.getDependencyRefs(), job.getTenantId());
        Map<String, String> jars = new LinkedHashMap<>();
        for (int i = 0; i < jarUris.size(); i++) {
            jars.put("dependency-" + (i + 1) + ".jar", encodeS3Jar(jarUris.get(i)));
        }
        return jars;
    }

    private String resolveFlinkBaseImage(FlinkJob job) {
        if (job.getClusterId() != null) {
            FlinkCluster cluster = flinkClusterService.getById(job.getClusterId());
            if (cluster != null && StringUtils.hasText(cluster.getImage())) {
                return cluster.getImage().trim();
            }
        }
        return defaultFlinkImage;
    }
}
