package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.File;

@Component
public class SqlRunnerJarResolver {

    @Value("${rayflow.flink.sql-runner-jar:}")
    private String sqlRunnerJarPath;

    public File resolve() {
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
