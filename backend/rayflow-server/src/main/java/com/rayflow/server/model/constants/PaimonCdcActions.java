package com.rayflow.server.model.constants;

import java.util.Map;
import java.util.Set;

public final class PaimonCdcActions {

    private static final Map<String, ConnectorDependency> ACTIONS = Map.of(
            "mysql_sync_database", new ConnectorDependency(
                    BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION,
                    true),
            "mysql_sync_table", new ConnectorDependency(
                    BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION,
                    true),
            "mongodb_sync_database", new ConnectorDependency(
                    BuiltinResourceNames.MONGODB_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION,
                    false),
            "mongodb_sync_table", new ConnectorDependency(
                    BuiltinResourceNames.MONGODB_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION,
                    false),
            "postgres_sync_table", new ConnectorDependency(
                    BuiltinResourceNames.POSTGRES_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION,
                    false),
            "kafka_sync_database", new ConnectorDependency(
                    BuiltinResourceNames.KAFKA_CONNECTOR_JAR_RESOURCE,
                    BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION,
                    false),
            "kafka_sync_table", new ConnectorDependency(
                    BuiltinResourceNames.KAFKA_CONNECTOR_JAR_RESOURCE,
                    BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION,
                    false));

    private PaimonCdcActions() {
    }

    public static ConnectorDependency resolve(String args) {
        return ACTIONS.get(actionName(args));
    }

    public static boolean looksLikeCdcAction(String args) {
        String action = actionName(args);
        return Set.of("mysql", "mongodb", "postgres", "kafka").stream()
                .anyMatch(source -> action.startsWith(source + "_sync_"));
    }

    public static Set<String> supportedActions() {
        return ACTIONS.keySet();
    }

    public static String actionName(String args) {
        if (args == null) {
            return "";
        }
        String normalized = args.trim();
        int separator = normalized.indexOf(' ');
        return separator < 0 ? normalized : normalized.substring(0, separator);
    }

    public record ConnectorDependency(String resourceName, String resourceVersion, boolean mysqlDriverRequired) {
    }
}
