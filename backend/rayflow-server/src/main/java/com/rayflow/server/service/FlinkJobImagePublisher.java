package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.service.submit.SqlRunnerJarResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.File;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobImagePublisher {

    public static final String SQL_RUNNER_JAR_URI = "local:///opt/rayflow/usrlib/rayflow-flink-sql-runner.jar";
    public static final String SQL_FILE_PATH = "/opt/rayflow/jobs/job.sql";

    private final ImageRegistryConfigService imageRegistryConfigService;
    private final SqlRunnerJarResolver sqlRunnerJarResolver;

    @Value("${rayflow.flink.builtin-runtime.image:flink:2.2.1}")
    private String defaultFlinkImage;

    @Value("${rayflow.image-publish.docker-bin:docker}")
    private String dockerBin;

    @Value("${rayflow.image-publish.timeout-seconds:900}")
    private long timeoutSeconds;

    @Value("${rayflow.image-publish.proxy:http://http.docker.internal:3128}")
    private String buildProxy;

    public boolean supports(FlinkJob job) {
        return "SQL".equalsIgnoreCase(job.getJobType())
                && ("K8S_APPLICATION".equalsIgnoreCase(job.getSubmitType())
                || "k8s-application".equalsIgnoreCase(job.getExecutionMode()));
    }

    public PublishResult publish(FlinkJob job, int versionNo) {
        if (!supports(job)) {
            return PublishResult.skipped();
        }
        if (!StringUtils.hasText(job.getContent())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s SQL 作业内容不能为空，无法发布镜像");
        }
        ImageRegistryConfigService.RegistryCredential registry = imageRegistryConfigService.requireEnabledCredential(job.getTenantId());
        String imageRef = buildImageRef(registry, job, versionNo);
        Path workDir = null;
        List<String> logs = new ArrayList<>();
        try {
            workDir = Files.createTempDirectory("rayflow-k8s-sql-image-");
            File runnerJar = sqlRunnerJarResolver.resolve();
            Files.copy(runnerJar.toPath(), workDir.resolve("rayflow-flink-sql-runner.jar"), StandardCopyOption.REPLACE_EXISTING);
            Files.writeString(workDir.resolve("job.sql"), job.getContent(), StandardCharsets.UTF_8);
            Files.writeString(workDir.resolve("Dockerfile"), dockerfile(), StandardCharsets.UTF_8);
            Files.writeString(workDir.resolve("buildkitd.toml"), buildkitConfig(registry), StandardCharsets.UTF_8);

            if (StringUtils.hasText(registry.username()) && StringUtils.hasText(registry.password())) {
                logs.add(runWithInput(workDir, registry.password(), dockerBin, "login", registry.registryAuthority(), "-u", registry.username(), "--password-stdin"));
            }
            String builderName = "rayflow-" + slug(job.getJobName()) + "-v" + versionNo + "-" + System.nanoTime();
            try {
                logs.add(run(workDir, dockerBin, "buildx", "create",
                        "--name", builderName,
                        "--driver", "docker-container",
                        "--config", workDir.resolve("buildkitd.toml").toString(),
                        "--driver-opt", "env.http_proxy=" + buildProxy,
                        "--driver-opt", "env.https_proxy=" + buildProxy,
                        "--driver-opt", "env.HTTP_PROXY=" + buildProxy,
                        "--driver-opt", "env.HTTPS_PROXY=" + buildProxy,
                        "--driver-opt", "env.no_proxy=" + registry.registryAuthority(),
                        "--driver-opt", "env.NO_PROXY=" + registry.registryAuthority()));
                logs.add(run(workDir, dockerBin, "buildx", "build",
                        "--builder", builderName,
                        "--push",
                        "--metadata-file", workDir.resolve("metadata.json").toString(),
                        "--build-arg", "FLINK_BASE_IMAGE=" + defaultFlinkImage,
                        "-t", imageRef,
                        "."));
            } finally {
                logs.add(runQuietly(workDir, dockerBin, "buildx", "rm", builderName));
            }
            String digest = resolveBuildxDigest(workDir, imageRef, logs);
            return new PublishResult(imageRef, digest, "PUBLISHED", joinLogs(logs));
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            logs.add(e.getMessage());
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业镜像发布失败: " + e.getMessage(), e);
        } finally {
            deleteQuietly(workDir);
        }
    }

    private String buildImageRef(ImageRegistryConfigService.RegistryCredential registry, FlinkJob job, int versionNo) {
        String namespace = StringUtils.hasText(registry.namespaceName()) ? registry.namespaceName().trim() + "/" : "";
        return registry.registryAuthority() + "/" + namespace + "rayflow-flink-sql-job:" + slug(job.getJobName()) + "-v" + versionNo;
    }

    private String dockerfile() {
        return """
                ARG FLINK_BASE_IMAGE=flink:2.2.1
                FROM ${FLINK_BASE_IMAGE}
                USER root
                RUN mkdir -p /opt/rayflow/usrlib /opt/rayflow/jobs
                COPY rayflow-flink-sql-runner.jar /opt/rayflow/usrlib/rayflow-flink-sql-runner.jar
                COPY job.sql /opt/rayflow/jobs/job.sql
                LABEL org.opencontainers.image.vendor="RayFlow"
                LABEL com.rayflow.job.type="flink-sql"
                """;
    }

    private String buildkitConfig(ImageRegistryConfigService.RegistryCredential registry) {
        URI uri = URI.create(registry.registryUrl());
        if (!"http".equalsIgnoreCase(uri.getScheme())) {
            return "";
        }
        return """
                [registry."%s"]
                  http = true
                  insecure = true
                """.formatted(registry.registryAuthority());
    }

    private String resolveBuildxDigest(Path workDir, String imageRef, List<String> logs) {
        try {
            String metadata = Files.readString(workDir.resolve("metadata.json"), StandardCharsets.UTF_8);
            String marker = "\"containerimage.digest\":\"";
            int start = metadata.indexOf(marker);
            if (start < 0) {
                return null;
            }
            start += marker.length();
            int end = metadata.indexOf('"', start);
            if (end <= start) {
                return null;
            }
            return imageRef + "@" + metadata.substring(start, end);
        } catch (Exception e) {
            logs.add("digest metadata parse failed: " + e.getMessage());
            return null;
        }
    }

    private String run(Path workDir, String... command) {
        return runWithInput(workDir, null, command);
    }

    private String runWithInput(Path workDir, String stdin, String... command) {
        try {
            ProcessBuilder builder = new ProcessBuilder(command);
            builder.directory(workDir.toFile());
            builder.redirectErrorStream(true);
            Process process = builder.start();
            if (stdin != null) {
                process.getOutputStream().write(stdin.getBytes(StandardCharsets.UTF_8));
                process.getOutputStream().write('\n');
            }
            process.getOutputStream().close();
            boolean finished = process.waitFor(Math.max(30, timeoutSeconds), TimeUnit.SECONDS);
            String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            if (!finished) {
                process.destroyForcibly();
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Docker 命令执行超时: " + String.join(" ", command));
            }
            if (process.exitValue() != 0) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Docker 命令执行失败: " + String.join(" ", command) + "\n" + output);
            }
            return output;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Docker 命令执行失败: " + e.getMessage(), e);
        }
    }

    private String runQuietly(Path workDir, String... command) {
        try {
            return run(workDir, command);
        } catch (Exception e) {
            return "cleanup command ignored: " + e.getMessage();
        }
    }

    private String joinLogs(List<String> logs) {
        String joined = String.join("\n", logs);
        return joined.length() > 12000 ? joined.substring(joined.length() - 12000) : joined;
    }

    private String slug(String value) {
        String normalized = value == null ? "job" : value.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9._-]+", "-");
        normalized = normalized.replaceAll("^-+", "").replaceAll("-+$", "");
        return normalized.isBlank() ? "job" : normalized;
    }

    private void deleteQuietly(Path path) {
        if (path == null) {
            return;
        }
        try (var stream = Files.walk(path)) {
            stream.sorted((a, b) -> b.compareTo(a)).forEach(item -> {
                try {
                    Files.deleteIfExists(item);
                } catch (Exception ignored) {
                    // best-effort cleanup
                }
            });
        } catch (Exception ignored) {
            // best-effort cleanup
        }
    }

    public record PublishResult(String imageUri, String imageDigest, String status, String log) {
        public static PublishResult skipped() {
            return new PublishResult(null, null, null, null);
        }
    }
}
