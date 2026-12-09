package com.rayflow.server.model.audit;

import com.rayflow.server.model.enums.JobTypeCompatibility;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

public final class AuditLogResourceLabels {
    public static final String JOB = "作业";
    public static final String JOB_GROUP = "作业目录";

    public record Route(Pattern path, String label, boolean fallbackOnly) {
    }

    private static final List<Route> ROUTES = List.of(
            new Route(Pattern.compile("(.*/)?api/jobs/groups(:move)?/?"), JOB_GROUP, false),
            new Route(Pattern.compile("(.*/)?api/sqlserver/procedure-deployment-jobs((/|:).*|/?)"), "SQL Server 过程部署", false),
            new Route(Pattern.compile("(.*/)?api/data-sources(/.*)?"), "数据源", false),
            new Route(Pattern.compile("(.*/)?api/flink-monitoring(/.*)?"), "Flink 监控", false),
            new Route(Pattern.compile("(.*/)?api/starrocks/connections(/[0-9]+((:|/)[a-z-]+)?)?/?"), "StarRocks 连接", false),
            new Route(Pattern.compile("(.*/)?api/debezium/jobs((/|:).*|/?)"), "Debezium CDC 作业", false),
            new Route(Pattern.compile("(.*/)?api/kafka/clusters(/.*)?"), "Kafka 集群", false),
            new Route(Pattern.compile("(.*/)?api/fluss/clusters(/.*)?"), "Fluss 集群", false),
            new Route(Pattern.compile("(.*/)?api/fluss/topics(/.*)?"), "Fluss Topic", false),
            new Route(Pattern.compile("(.*/)?api/jobs:(import(/validate)?|validate-import)/?"), JOB, true));

    private AuditLogResourceLabels() {
    }

    public static List<Route> routes() {
        return ROUTES;
    }

    public static String resolve(String requestPath, String storedType) {
        if (requestPath != null) {
            for (Route route : ROUTES) {
                if (route.path().matcher(requestPath).matches()
                        && (!route.fallbackOnly() || storedType == null || storedType.isBlank())) {
                    return route.label();
                }
            }
        }
        return storedType;
    }

    public static String jobType(String type) {
        if (type == null) return JOB;
        String normalized = JobTypeCompatibility.normalizeType(type.trim().toUpperCase(Locale.ROOT));
        return switch (normalized) {
            case "SQL", "JAR" -> "Flink 作业";
            case "FLINK_UDF" -> "Flink UDF";
            case "SHELL" -> "Shell 作业";
            case "DB_SQL" -> "DB SQL 作业";
            default -> JOB;
        };
    }
}
