package com.rayflow.server.service.submit;

import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

@Slf4j
@Component
public class RestFlinkJobSubmitter implements FlinkJobSubmitter {

    @Value("${rayflow.flink.rest-connect-timeout-ms:3000}")
    private int connectTimeoutMs;

    @Value("${rayflow.flink.rest-read-timeout-ms:10000}")
    private int readTimeoutMs;

    @Value("${rayflow.flink.sql-runner-jar:}")
    private String sqlRunnerJarPath;

    @Override
    public String submit(FlinkJob job, FlinkCluster cluster) {
        FlinkRestClient restClient = new FlinkRestClient(cluster.getAddress(), connectTimeoutMs, readTimeoutMs);
        if (!restClient.isHealthy()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 运行集群连接失败，请检查集群地址或状态: " + cluster.getAddress());
        }

        if ("JAR".equalsIgnoreCase(job.getJobType())) {
            if (isBlank(job.getContent())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 作业包路径不能为空");
            }
            File jarFile = new File(job.getContent().trim());
            if (!jarFile.exists() || !jarFile.isFile()) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 文件不存在，无法提交到 Flink: " + job.getContent());
            }
            try {
                log.info("REST Submitter: Submitting real JAR job to Flink: id={}, name={}, file={}", job.getId(), job.getJobName(), jarFile.getAbsolutePath());
                String jarId = restClient.uploadJar(jarFile);
                return restClient.runJar(jarId, job.getMainClass(), job.getArgs(), job.getParallelism(), job.getSavepointPath());
            } catch (Exception e) {
                log.error("Failed to upload/run JAR job on Flink cluster: {}", e.getMessage());
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 物理提交 JAR 失败: " + e.getMessage());
            }
        } else if ("SQL".equalsIgnoreCase(job.getJobType())) {
            if (isBlank(job.getContent())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 作业内容不能为空");
            }
            File runnerJar = resolveSqlRunnerJar();
            try {
                log.info("REST Submitter: Submitting SQL job to Flink via RayFlow SQL runner: id={}, name={}, runner={}", job.getId(), job.getJobName(), runnerJar.getAbsolutePath());
                String jarId = restClient.uploadJar(runnerJar);
                String sqlBase64 = Base64.getUrlEncoder()
                        .withoutPadding()
                        .encodeToString(job.getContent().getBytes(StandardCharsets.UTF_8));
                String jobNameBase64 = Base64.getUrlEncoder()
                        .withoutPadding()
                        .encodeToString(job.getJobName().getBytes(StandardCharsets.UTF_8));
                String programArgs = "--sql-base64 " + sqlBase64
                        + " --job-name-base64 " + jobNameBase64
                        + " --parallelism " + (job.getParallelism() == null ? 1 : job.getParallelism());
                return restClient.runJar(
                        jarId,
                        "com.rayflow.flink.sqlrunner.RayFlowSqlRunner",
                        programArgs,
                        job.getParallelism(),
                        job.getSavepointPath()
                );
            } catch (BusinessException e) {
                throw e;
            } catch (Exception e) {
                log.error("Failed to upload/run SQL job on Flink cluster: {}", e.getMessage());
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 物理提交 SQL 失败: " + e.getMessage());
            }
        } else {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的 Flink 作业类型: " + job.getJobType());
        }
    }

    private File resolveSqlRunnerJar() {
        File configured = isBlank(sqlRunnerJarPath) ? null : new File(sqlRunnerJarPath.trim());
        if (configured != null && configured.exists() && configured.isFile()) {
            return configured;
        }

        String userDir = System.getProperty("user.dir", ".");
        File[] candidates = new File[] {
                new File(userDir, "../rayflow-flink-sql-runner/target/rayflow-flink-sql-runner-0.0.1.jar"),
                new File(userDir, "rayflow-flink-sql-runner/target/rayflow-flink-sql-runner-0.0.1.jar"),
                new File(userDir, "backend/rayflow-flink-sql-runner/target/rayflow-flink-sql-runner-0.0.1.jar"),
                new File("/app/rayflow-flink-sql-runner.jar")
        };
        for (File candidate : candidates) {
            if (candidate.exists() && candidate.isFile()) {
                return candidate;
            }
        }

        String message = "SQL Runner JAR 不存在，请先构建 backend/rayflow-flink-sql-runner，或配置 rayflow.flink.sql-runner-jar";
        if (configured != null) {
            message += ": " + configured.getAbsolutePath();
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
