package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.config.properties.RayflowImagePublishProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.service.submit.S3JarResolver;
import com.rayflow.server.service.submit.SqlRunnerJarResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Base64;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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

    public static final String SQL_RUNNER_JAR_URI = "local:///opt/flink/usrlib/rayflow-flink-sql-runner.jar";
    public static final String JOB_JAR_URI = "local:///opt/flink/usrlib/job.jar";
    public static final String SQL_FILE_PATH = "/opt/rayflow/jobs/job.sql";
    private static final Pattern UNRESOLVED_SQL_PLACEHOLDER = Pattern.compile("\\$\\{[A-Za-z_][A-Za-z0-9_-]*}");

    private final ImageRegistryConfigService imageRegistryConfigService;
    private final SqlRunnerJarResolver sqlRunnerJarResolver;
    private final S3JarResolver s3JarResolver;
    private final FlinkJarResourceService flinkJarResourceService;
    private final FlinkJobDependencyValidator dependencyValidator;
    private final ImageBuildWorkerClient workerClient;
    private final FlinkClusterService flinkClusterService;
    private final RayflowFlinkProperties flinkProperties;
    private final RayflowImagePublishProperties imagePublishProperties;
    private final PlatformSettingsService platformSettingsService;
    private final VariableService variableService;

    public boolean supports(FlinkJob job) {
        return ("SQL".equalsIgnoreCase(job.getJobType()) || "JAR".equalsIgnoreCase(job.getJobType()))
                && FlinkK8sMode.isApplication(job);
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
        FlinkJarResource mainJar = "JAR".equalsIgnoreCase(job.getJobType())
                ? flinkJarResourceService.findActiveByStorageUriForTenant(job.getJarUri(), job.getTenantId())
                : null;
        if (mainJar != null && !"USER_LIB".equalsIgnoreCase(mainJar.getLoadTarget())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "JAR 作业主包必须选择用途为“作业依赖”的 JAR 资源");
        }
        String mainJarDownloadUrl = mainJar == null ? "" : s3JarResolver.presignDownloadUrl(mainJar.getStorageUri());
        String mainJarChecksum = mainJar == null ? "" : mainJar.getChecksum();
        List<ImageBuildWorkerClient.DependencyJarPayload> dependencyJars = resolveDependencyJars(job);

        boolean insecure = registry.registryUrl().toLowerCase(Locale.ROOT).startsWith("http://");

        String taskId = UUID.randomUUID().toString();

        ImageBuildWorkerClient.BuildPayload payload = new ImageBuildWorkerClient.BuildPayload(
                taskId,
                registry.registryAuthority(),
                registry.namespaceName(),
                registry.username(),
                registry.password(),
                job.getJobType(),
                resolveSqlContent(job),
                job.getId(),
                job.getJobName(),
                versionNo,
                resolveFlinkBaseImage(job),
                runnerJarBase64,
                mainJarDownloadUrl,
                mainJarChecksum,
                dependencyJars,
                insecure,
                imagePublishProperties.proxy(),
                resolveBuildkitImage()
        );

        String returnedTaskId = workerClient.submitBuild(payload);
        log.info("[image-publisher] submitted async build: job={} versionNo={} taskId={}", job.getJobName(), versionNo, returnedTaskId);
        return returnedTaskId;
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private String resolveSqlContent(FlinkJob job) {
        if (!"SQL".equalsIgnoreCase(job.getJobType())) {
            return job.getContent();
        }
        String rendered = variableService.renderSql(job.getContent(), job.getTenantId());
        Matcher matcher = UNRESOLVED_SQL_PLACEHOLDER.matcher(rendered == null ? "" : rendered);
        if (matcher.find()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "K8s SQL 作业仍存在未解析变量，已阻止镜像发布: " + matcher.group());
        }
        return rendered;
    }

    private String encodeFile(File jarFile, String message) {
        try {
            byte[] bytes = Files.readAllBytes(jarFile.toPath());
            return Base64.getEncoder().encodeToString(bytes);
        } catch (IOException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    message + ": " + e.getMessage(), e);
        }
    }

    private List<ImageBuildWorkerClient.DependencyJarPayload> resolveDependencyJars(FlinkJob job) {
        List<FlinkJarResource> resources = dependencyValidator.validate(job, resolveFlinkRuntimeVersion(job));
        List<ImageBuildWorkerClient.DependencyJarPayload> jars = new ArrayList<>();
        for (FlinkJarResource resource : resources) {
            jars.add(new ImageBuildWorkerClient.DependencyJarPayload(
                    dependencyFileName(resource),
                    resource.getLoadTarget(),
                    resource.getPluginDirectory(),
                    s3JarResolver.presignDownloadUrl(resource.getStorageUri()),
                    resource.getChecksum()));
        }
        return jars;
    }

    private String resolveBuildkitImage() {
        String configured = platformSettingsService.getSettings().getBuildkitImage();
        if (StringUtils.hasText(configured)) {
            return configured.trim();
        }
        if (StringUtils.hasText(imagePublishProperties.buildkitImage())) {
            return imagePublishProperties.buildkitImage().trim();
        }
        return "";
    }

    private String resolveFlinkRuntimeVersion(FlinkJob job) {
        if (job.getClusterId() != null) {
            FlinkCluster cluster = flinkClusterService.getById(job.getClusterId());
            if (cluster != null && StringUtils.hasText(cluster.getFlinkVersion())) {
                return cluster.getFlinkVersion().trim();
            }
        }
        return flinkProperties.builtinRuntime().version();
    }


    private String dependencyFileName(FlinkJarResource resource) {
        String uri = resource.getStorageUri();
        String fileName = uri.substring(uri.lastIndexOf('/') + 1);
        if (!StringUtils.hasText(fileName) || !fileName.toLowerCase(Locale.ROOT).endsWith(".jar")) {
            fileName = resource.getResourceName() + "-" + resource.getResourceVersion() + ".jar";
        }
        return resource.getId() + "-" + fileName;
    }

    private String resolveFlinkBaseImage(FlinkJob job) {
        if (job.getClusterId() != null) {
            FlinkCluster cluster = flinkClusterService.getById(job.getClusterId());
            if (cluster != null && StringUtils.hasText(cluster.getImage())) {
                return cluster.getImage().trim();
            }
        }
        return flinkProperties.builtinRuntime().image();
    }
}
