package com.rayflow.server.service.dependency;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import org.springframework.stereotype.Component;

import java.util.List;

/** Only reviewed, published coordinates can be downloaded; clients never supply a URL or path. */
@Component
public class FlinkDependencyCatalog {
    public record Artifact(String id, String name, String groupId, String version, String loadTarget, String purpose) {
        public String filename() { return id + "-" + version + ".jar"; }
        public String mavenPath() { return groupId.replace('.', '/') + "/" + id + "/" + version + "/" + filename(); }
        public String sourceUrl() { return "https://repo.maven.apache.org/maven2/" + mavenPath(); }
    }
    public record Profile(String id, String flinkVersion, String label, boolean available, String reason,
                          List<Artifact> components) { }

    public List<Profile> profiles() {
        String p = BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION;
        String c = BuiltinResourceNames.FLINK_CDC_JAR_VERSION;
        return List.of(new Profile("flink-" + BuiltinResourceNames.FLINK_VERSION, BuiltinResourceNames.FLINK_VERSION,
                "Flink " + BuiltinResourceNames.FLINK_VERSION, true, "", List.of(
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
        )), new Profile("flink-2.3.0", "2.3.0", "Flink 2.3.0", false,
                "Paimon、Kafka、CDC 的官方配套尚不完整，暂不支持整套准备。", List.of()));
    }

    public Profile require(String id) {
        return profiles().stream().filter(p -> p.id().equals(id)).findFirst()
                .orElseThrow(() -> new BusinessException(400, "不支持的依赖版本"));
    }

    public Artifact requireArtifact(Profile profile, String id) {
        return profile.components().stream().filter(a -> a.id().equals(id)).findFirst()
                .orElseThrow(() -> new BusinessException(400, "清单中不存在此组件"));
    }
}
