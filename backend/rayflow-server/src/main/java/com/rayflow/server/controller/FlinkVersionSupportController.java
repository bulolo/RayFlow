package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** Read-only release baseline; does not infer compatibility from cluster health or installed files. */
@Tag(name = "Flink Version Support")
@RestController
@RequestMapping("/api/flink/version-support")
@RequireWorkspacePermission("flink-runtime")
public class FlinkVersionSupportController {

    public record ComponentVersion(String name, String version, String purpose, String status, String sourceUrl) { }
    public record PlannedVersion(String flinkVersion, String flinkLine, String source, String checkedOn,
                                 List<ComponentVersion> components) { }
    public record VersionSupport(String flinkVersion, String flinkLine, String source, String checkedOn,
                                 List<ComponentVersion> components, List<PlannedVersion> plannedVersions) { }

    @Operation(summary = "获取平台内置及规划中的 Flink 依赖版本清单", operationId = "getFlinkVersionSupport")
    @GetMapping
    public R<VersionSupport> getVersionSupport() {
        return R.ok(new VersionSupport(
                BuiltinResourceNames.FLINK_VERSION,
                BuiltinResourceNames.FLINK_LINE,
                "官方文档与发行记录", "2026-09-16",
                List.of(
                        new ComponentVersion("Apache Flink", BuiltinResourceNames.FLINK_VERSION, "流批计算与 SQL 执行", "可用", "https://flink.apache.org/2026/05/15/apache-flink-2.2.1-release-announcement/"),
                        new ComponentVersion("Paimon Flink Adapter", BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION,
                                "Paimon 表读写；适配 Flink " + BuiltinResourceNames.FLINK_LINE + ".x", "可用", "https://paimon.apache.org/docs/1.4/flink/quick-start/"),
                        new ComponentVersion("Paimon S3", BuiltinResourceNames.PAIMON_S3_JAR_VERSION, "Paimon 访问 S3 兼容对象存储", "可用", "https://paimon.apache.org/docs/1.4/maintenance/filesystems/#s3"),
                        new ComponentVersion("Paimon Action", BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION, "Paimon 表压缩、合并与分区维护", "可用", "https://paimon.apache.org/docs/1.4/flink/action-jars/"),
                        new ComponentVersion("Paimon CDC", BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_VERSION, "数据库变更同步入 Paimon 表", "可用", "https://paimon.apache.org/docs/1.4/cdc-ingestion/overview/"),
                        new ComponentVersion("Kafka SQL Connector", BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION, "SQL 读写 Kafka；适配 Flink 2.2.x", "可用", "https://nightlies.apache.org/flink/flink-docs-release-2.2/docs/connectors/table/kafka/"),
                        new ComponentVersion("MySQL CDC", BuiltinResourceNames.FLINK_CDC_JAR_VERSION, "MySQL 全量及增量采集；适配 Flink 2.2.x", "可用", "https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/#supported-flink-versions"),
                        new ComponentVersion("PostgreSQL CDC", BuiltinResourceNames.FLINK_CDC_JAR_VERSION, "PostgreSQL 全量及增量采集；适配 Flink 2.2.x", "可用", "https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/#supported-flink-versions"),
                        new ComponentVersion("MongoDB CDC", BuiltinResourceNames.FLINK_CDC_JAR_VERSION, "MongoDB 全量及增量采集；适配 Flink 2.2.x", "可用", "https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/#supported-flink-versions"),
                        new ComponentVersion("SQL Server CDC", BuiltinResourceNames.FLINK_CDC_JAR_VERSION, "SQL Server 全量及增量采集；适配 Flink 2.2.x", "可用", "https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/#supported-flink-versions"),
                        new ComponentVersion("MySQL JDBC Driver", BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION, "JDBC 连接 MySQL 5.6/5.7/8.0；非 Flink Connector", "可用 · 通用驱动", "https://dev.mysql.com/doc/relnotes/connector-j/en/news-8-0-27.html"),
                        new ComponentVersion("Flink Shaded Hadoop", BuiltinResourceNames.FLINK_HADOOP_JAR_VERSION, "提供 Hadoop 类库；可由 HADOOP_CLASSPATH 替代", "按需使用", "https://paimon.apache.org/docs/1.4/flink/quick-start/#start"),
                        new ComponentVersion("Flink Kubernetes Operator", "1.15.0",
                                "Kubernetes 作业管理；官方矩阵支持 Flink 2.2.x", "支持", "https://flink.apache.org/2026/05/26/apache-flink-kubernetes-operator-1.15.0-release-announcement/")
                ), List.of(plannedFlink23())));
    }

    private static PlannedVersion plannedFlink23() {
        String paimon = "https://paimon.apache.org/docs/2.0/flink/quick-start/";
        String cdc = "https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/#supported-flink-versions";
        return new PlannedVersion("2.3.0", "2.3", "官方文档与发行记录", "2026-09-16", List.of(
                new ComponentVersion("Apache Flink", "2.3.0", "流批计算与 SQL 执行", "可用",
                        "https://flink.apache.org/2026/06/25/apache-flink-2.3.0-release-announcement/"),
                new ComponentVersion("Paimon Flink Adapter", null, "Paimon 表读写；2.0.0 尚无 Flink 2.3 包", "未找到适配包", paimon),
                new ComponentVersion("Paimon S3", "2.0.0", "Paimon 访问 S3；在 Flink 中需配套 Adapter", "缺少配套 Adapter", paimon),
                new ComponentVersion("Paimon Action", "2.0.0", "Paimon 表压缩、合并与分区维护", "官方支持范围未包含 2.3.x", paimon),
                new ComponentVersion("Paimon CDC", "2.0.0", "数据库变更同步入 Paimon 表", "官方支持范围未包含 2.3.x", paimon),
                new ComponentVersion("Kafka SQL Connector", null, "SQL 读写 Kafka；尚无 Flink 2.3 官方包", "暂无官方版本",
                        "https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/table/kafka/"),
                new ComponentVersion("MySQL CDC", null, "MySQL 全量及增量采集；3.6 仅适配 1.20/2.2", "官方支持范围未包含 2.3.x", cdc),
                new ComponentVersion("PostgreSQL CDC", null, "PostgreSQL 全量及增量采集；3.6 仅适配 1.20/2.2", "官方支持范围未包含 2.3.x", cdc),
                new ComponentVersion("MongoDB CDC", null, "MongoDB 全量及增量采集；3.6 仅适配 1.20/2.2", "官方支持范围未包含 2.3.x", cdc),
                new ComponentVersion("SQL Server CDC", null, "SQL Server 全量及增量采集；3.6 仅适配 1.20/2.2", "官方支持范围未包含 2.3.x", cdc),
                new ComponentVersion("MySQL JDBC Driver", "8.0.27", "JDBC 连接 MySQL 5.6/5.7/8.0；非 Flink Connector", "可用 · 通用驱动", "https://dev.mysql.com/doc/relnotes/connector-j/en/news-8-0-27.html"),
                new ComponentVersion("Flink Shaded Hadoop", "按 Hadoop 环境选择", "访问 HDFS；依赖版本按 Hadoop 环境选择", "按需使用", "https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/deployment/filesystems/overview/"),
                new ComponentVersion("Flink Kubernetes Operator", "1.16.0", "Kubernetes 作业管理；官方矩阵支持 Flink 2.2/2.3", "支持",
                        "https://flink.apache.org/2026/09/15/apache-flink-kubernetes-operator-1.16.0-release-announcement/")
        ));
    }
}
