package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowStreamParkProperties;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;
import org.springframework.util.StringUtils;

import java.io.ByteArrayOutputStream;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.Inflater;

@Slf4j
@Repository
@RequiredArgsConstructor
public class StreamParkSourceRepository {

    static final String STREAM_PARK_JOB_QUERY = """
            SELECT
              a.id AS source_id,
              a.job_type AS source_job_type,
              a.job_name,
              a.tags,
              a.description,
              COALESCE(NULLIF(TRIM(u.username), ''), NULLIF(TRIM(u.nick_name), '')) AS source_creator,
              COALESCE(NULLIF(a.total_task, 0), NULLIF(a.total_slot, 0), 1) AS parallelism,
              a.jar,
              a.main_class,
              s.sql AS encoded_sql,
              a.args,
              a.options,
              a.hot_params,
              a.dynamic_properties,
              a.dependency AS app_dependency,
              s.dependency AS sql_dependency
            FROM t_flink_app a
            LEFT JOIN t_user u ON u.user_id = a.user_id
            LEFT JOIN t_flink_effective e
              ON e.id = (
                SELECT e2.id
                FROM t_flink_effective e2
                WHERE e2.app_id = a.id AND e2.target_type = 2
                ORDER BY e2.create_time DESC, e2.id DESC
                LIMIT 1
              )
            LEFT JOIN t_flink_sql s
              ON s.id = COALESCE(
                (
                  SELECT s2.id
                  FROM t_flink_sql s2
                  WHERE s2.app_id = a.id
                    AND s2.candidate = 1
                    AND NULLIF(TRIM(s2.sql), '') IS NOT NULL
                  ORDER BY s2.version DESC, s2.create_time DESC, s2.id DESC
                  LIMIT 1
                ),
                e.target_id
              )
            WHERE a.job_name = ? LIMIT 1
            """;

    private final RayflowStreamParkProperties streamParkProperties;

    public SourceJob fetchJob(String jobName) {
        try (Connection conn = getStreamParkConnection();
             PreparedStatement ps = conn.prepareStatement(STREAM_PARK_JOB_QUERY)) {
            ps.setString(1, jobName);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    return readSourceJob(rs);
                }
            }
        } catch (Exception e) {
            log.error("Failed to fetch job from StreamPark", e);
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "从 StreamPark 读取作业失败: " + e.getMessage());
        }
        return null;
    }

    public List<SourceVariable> fetchVariables(Set<String> names) {
        List<SourceVariable> list = new ArrayList<>();
        String placeholders = String.join(",", names.stream().map(name -> "?").toList());
        String sql = "SELECT variable_code, variable_value, description "
                + "FROM t_variable WHERE variable_code IN (" + placeholders + ") "
                + "ORDER BY modify_time DESC, id DESC";
        try (Connection conn = getStreamParkConnection();
             PreparedStatement ps = conn.prepareStatement(sql)) {
            int idx = 1;
            for (String name : names) {
                ps.setString(idx++, name);
            }
            try (ResultSet rs = ps.executeQuery()) {
                Set<String> seen = new HashSet<>();
                while (rs.next()) {
                    String code = rs.getString("variable_code");
                    if (code == null || seen.contains(code)) {
                        continue;
                    }
                    seen.add(code);
                    SourceVariable variable = new SourceVariable();
                    variable.setVariableName(code);
                    variable.setVariableValue(rs.getString("variable_value"));
                    variable.setDescription(rs.getString("description"));
                    list.add(variable);
                }
            }
        } catch (Exception e) {
            log.warn("Failed to fetch variables from StreamPark", e);
        }
        return list;
    }

    private SourceJob readSourceJob(ResultSet rs) throws SQLException {
        SourceJob job = new SourceJob();
        job.setSourceId(rs.getInt("source_id"));
        job.setSourceJobType(rs.getObject("source_job_type") != null ? rs.getInt("source_job_type") : null);
        job.setJobName(rs.getString("job_name"));
        job.setTags(rs.getString("tags"));
        job.setDescription(rs.getString("description"));
        job.setSourceCreator(rs.getString("source_creator"));
        job.setParallelism(rs.getInt("parallelism"));
        job.setJar(rs.getString("jar"));
        job.setMainClass(rs.getString("main_class"));
        job.setSql(rs.getString("encoded_sql"));
        validateSelectedSql(job.getSourceJobType(), job.getJobName(), job.getSql());
        job.setDecodedSql(decodeStreamParkSql(job.getSql()));
        job.setArgs(rs.getString("args"));
        job.setOptions(rs.getString("options"));
        job.setHotParams(rs.getString("hot_params"));
        job.setDynamicProperties(rs.getString("dynamic_properties"));
        job.setDependency(rs.getString("app_dependency"));
        job.setSqlDependency(rs.getString("sql_dependency"));
        return job;
    }

    static void validateSelectedSql(Integer sourceJobType, String jobName, String encodedSql) {
        if (Integer.valueOf(2).equals(sourceJobType) && !StringUtils.hasText(encodedSql)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "StreamPark Flink SQL 作业没有 candidate 或 effective SQL: " + jobName);
        }
    }

    private Connection getStreamParkConnection() throws SQLException {
        if (!StringUtils.hasText(streamParkProperties.host())
                || !StringUtils.hasText(streamParkProperties.username())
                || !StringUtils.hasText(streamParkProperties.database())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StreamPark 数据源未配置");
        }
        String url = String.format("jdbc:mysql://%s:%s/%s?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC",
                streamParkProperties.host(), streamParkProperties.port(), streamParkProperties.database());
        return DriverManager.getConnection(url, streamParkProperties.username(), streamParkProperties.password());
    }

    private static String decodeStreamParkSql(String encoded) {
        if (!StringUtils.hasText(encoded)) {
            return "";
        }
        try {
            byte[] raw = Base64.getDecoder().decode(encoded);
            Inflater inflater = new Inflater();
            inflater.setInput(raw);
            byte[] buffer = new byte[4096];
            ByteArrayOutputStream outputStream = new ByteArrayOutputStream();
            while (!inflater.finished()) {
                int count = inflater.inflate(buffer);
                if (count == 0 && inflater.needsInput()) {
                    break;
                }
                outputStream.write(buffer, 0, count);
            }
            inflater.end();
            return outputStream.toString(java.nio.charset.StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StreamPark SQL 解码失败: " + e.getMessage());
        }
    }

    @Data
    public static class SourceJob {
        private int sourceId;
        private Integer sourceJobType;
        private String jobName;
        private String tags;
        private String description;
        private String sourceCreator;
        private Integer parallelism;
        private String jar;
        private String mainClass;
        private String sql;
        private String decodedSql;
        private String args;
        private String options;
        private String hotParams;
        private String dynamicProperties;
        private String dependency;
        private String sqlDependency;
    }

    @Data
    public static class SourceVariable {
        private String variableName;
        private String variableValue;
        private String description;
    }
}
