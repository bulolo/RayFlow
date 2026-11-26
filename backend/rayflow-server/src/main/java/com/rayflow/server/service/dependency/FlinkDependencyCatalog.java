package com.rayflow.server.service.dependency;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import io.swagger.v3.oas.annotations.media.Schema;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.stream.Collectors;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;

/** Administrator-maintained Maven Central coordinates, with built-in defaults for upgrades. */
@Component
public class FlinkDependencyCatalog {
    static final String MAVEN_REPOSITORY_URL = "https://maven.aliyun.com/repository/public/";
    private static final Set<String> DEFAULT_ARTIFACT_COORDINATES = defaults().stream()
            .flatMap(profile -> profile.components().stream())
            .map(artifact -> artifact.groupId() + ":" + artifact.id())
            .collect(Collectors.toUnmodifiableSet());

    @Schema(name = "FlinkDependencyArtifact", requiredProperties = {"id", "name", "groupId", "version", "loadTarget", "purpose"})
    public record Artifact(String id, String name, String groupId, String version, String loadTarget, String purpose) {
        public Artifact withVersion(String version) { return new Artifact(id, name, groupId, version, loadTarget, purpose); }
        public String filename() { return id + "-" + version + ".jar"; }
        public String mavenPath() { return groupId.replace('.', '/') + "/" + id + "/" + version + "/" + filename(); }
        public String sourceUrl() { return MAVEN_REPOSITORY_URL + mavenPath(); }
    }
    @Schema(name = "FlinkDependencyProfile", requiredProperties = {
            "id", "flinkVersion", "minimumFlinkVersion", "label", "available", "reason", "components"})
    public record Profile(String id, String flinkVersion, String minimumFlinkVersion, String label, boolean available, String reason,
                          List<Artifact> components) { }

    private final JdbcTemplate db;
    private final ObjectMapper json;

    public FlinkDependencyCatalog(JdbcTemplate db, ObjectMapper json) {
        this.db = db; this.json = json;
    }

    public List<Profile> profiles() {
        Map<String, Profile> profiles = new LinkedHashMap<>();
        defaults().forEach(p -> profiles.put(p.id(), p));
        db.query("SELECT definition_json FROM rf_flink_dependency_profile ORDER BY profile_id",
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                    try {
                        Profile profile = json.readValue(rs.getString(1), Profile.class);
                        profiles.put(profile.id(), profile);
                    } catch (java.io.IOException e) { throw new IllegalStateException("依赖档案读取失败", e); }
                });
        return List.copyOf(profiles.values());
    }

    public Profile save(Profile profile) {
        validate(profile);
        try {
            db.update("INSERT INTO rf_flink_dependency_profile(profile_id,definition_json) VALUES (?,?) "
                    + "ON CONFLICT (profile_id) DO UPDATE SET definition_json=EXCLUDED.definition_json,updated_at=CURRENT_TIMESTAMP",
                    profile.id(), json.writeValueAsString(profile));
        } catch (java.io.IOException e) { throw new IllegalStateException(e); }
        return profile;
    }

    public static void validate(Profile p) {
        if (p == null || p.flinkVersion() == null || !p.flinkVersion().matches("(?:0|[1-9][0-9]{0,2})\\.(?:0|[1-9][0-9]{0,2})\\.x")
                || !Objects.equals(p.id(), "flink-" + p.flinkVersion())) throw invalid("版本线格式应为 2.4.x");
        String line = p.flinkVersion().substring(0, p.flinkVersion().length() - 1);
        if (p.minimumFlinkVersion() == null || !p.minimumFlinkVersion().matches("(?:0|[1-9][0-9]{0,2})\\.(?:0|[1-9][0-9]{0,2})\\.(?:0|[1-9][0-9]{0,5})")
                || !p.minimumFlinkVersion().startsWith(line)
                || (p.flinkVersion().equals("2.2.x") && p.minimumFlinkVersion().equals("2.2.0")))
            throw invalid("最低版本必须属于当前版本线；2.2.x 最低支持 2.2.1");
        if (p.label() == null || p.label().isBlank() || p.label().length() > 128
                || p.reason() == null || p.reason().length() > 500 || p.components() == null || p.components().size() > 100)
            throw invalid("档案名称或组件数量不合法（最多 100 个组件）");
        Set<String> ids = new HashSet<>();
        for (Artifact a : p.components()) {
            if (a == null || a.id() == null || !a.id().matches("[A-Za-z0-9][A-Za-z0-9._-]{0,127}") || a.id().contains("..")
                    || !ids.add(a.id()) || a.groupId() == null || a.groupId().length() > 200
                    || !a.groupId().matches("[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*")
                    || !validVersion(a.version()) || a.name() == null || a.name().isBlank() || a.name().length() > 128
                    || a.purpose() == null || a.purpose().length() > 500 || !"FLINK_LIB".equals(a.loadTarget()))
                throw invalid("组件名称、Maven 坐标或版本不合法；artifactId 不能重复");
        }
        for (String left : ids) for (String right : ids) {
            if (!left.equals(right) && right.matches(java.util.regex.Pattern.quote(left) + "-[0-9].*"))
                throw invalid("组件 artifactId 与已有组件的版本命名冲突：" + left + " / " + right);
        }
    }

    public static boolean validVersion(String version) {
        return version != null && version.matches("[0-9][A-Za-z0-9._+-]{0,63}") && !version.contains("..");
    }

    private static BusinessException invalid(String message) { return new BusinessException(400, message); }

    public static List<Profile> defaults() {
        String p = BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION;
        String c = BuiltinResourceNames.FLINK_CDC_JAR_VERSION;
        return List.of(new Profile("flink-2.2.x", "2.2.x", "2.2.1",
                "Flink 2.2.x", true, "", List.of(
                new Artifact("paimon-flink-" + BuiltinResourceNames.FLINK_LINE, "Paimon Flink Adapter", "org.apache.paimon", p, "FLINK_LIB", "Paimon 表格式运行时"),
                new Artifact("paimon-s3", "Paimon S3", "org.apache.paimon", p, "FLINK_LIB", "Paimon S3 文件系统"),
                new Artifact("paimon-flink-action", "Paimon Action", "org.apache.paimon", p, "FLINK_LIB", "Paimon Action 主 JAR"),
                new Artifact("paimon-flink-cdc", "Paimon CDC", "org.apache.paimon", p, "FLINK_LIB", "Paimon CDC 支持"),
                new Artifact("flink-sql-connector-kafka", "Kafka SQL Connector", "org.apache.flink", BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION, "FLINK_LIB", "Kafka SQL Connector"),
                new Artifact("flink-sql-connector-mysql-cdc", "MySQL CDC", "org.apache.flink", c, "FLINK_LIB", "MySQL CDC Connector"),
                new Artifact("flink-sql-connector-postgres-cdc", "PostgreSQL CDC", "org.apache.flink", c, "FLINK_LIB", "PostgreSQL CDC Connector"),
                new Artifact("flink-sql-connector-mongodb-cdc", "MongoDB CDC", "org.apache.flink", c, "FLINK_LIB", "MongoDB CDC Connector"),
                new Artifact("flink-sql-connector-sqlserver-cdc", "SQL Server CDC", "org.apache.flink", c, "FLINK_LIB", "SQL Server CDC Connector"),
                new Artifact("mysql-connector-java", "MySQL JDBC Driver", "mysql", BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION, "FLINK_LIB", "MySQL JDBC 驱动"),
                new Artifact("flink-shaded-hadoop-2-uber", "Flink Shaded Hadoop", "org.apache.flink", BuiltinResourceNames.FLINK_HADOOP_JAR_VERSION, "FLINK_LIB", "Hadoop 兼容依赖")
        )), new Profile("flink-2.3.x", "2.3.x", "2.3.0", "Flink 2.3.x", true,
                "按 2.2.x 的组件范围维护，目前仅预置同款通用 MySQL JDBC 驱动；其余组件待确认 Flink 2.3 正式适配后加入。", List.of(
                new Artifact("mysql-connector-java", "MySQL JDBC Driver", "mysql", BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION, "FLINK_LIB", "MySQL JDBC 驱动")
        )));
    }

    static boolean isDefaultArtifact(String artifactId, String groupId) {
        return artifactId != null
                && groupId != null
                && DEFAULT_ARTIFACT_COORDINATES.contains(groupId + ":" + artifactId);
    }

    public Profile require(String id) {
        String compatibleId = "flink-2.2.1".equals(id) ? "flink-2.2.x" : id;
        return profiles().stream().filter(p -> p.id().equals(compatibleId)).findFirst()
                .orElseThrow(() -> new BusinessException(400, "不支持的依赖版本"));
    }

    public Artifact requireArtifact(Profile profile, String id) {
        return profile.components().stream().filter(a -> a.id().equals(id)).findFirst()
                .orElseThrow(() -> new BusinessException(400, "清单中不存在此组件"));
    }
}
