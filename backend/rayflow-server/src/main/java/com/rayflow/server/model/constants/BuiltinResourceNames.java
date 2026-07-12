package com.rayflow.server.model.constants;

public final class BuiltinResourceNames {

    public static final String DEFAULT_TENANT_SLUG = "default";
    public static final String PAIMON_CATALOG = "paimon";
    public static final String PAIMON_CATALOG_VARIABLE = "rayflow-paimon-catalog";
    public static final String LAKEHOUSE_WAREHOUSE_PREFIX = "lakehouse";
    public static final String IN_APP_NOTIFICATION_CHANNEL = "站内通知";
    public static final String PAIMON_ACTION_JAR_RESOURCE = "paimon-flink-action";
    public static final String PAIMON_ACTION_JAR_VERSION = "1.4.2";
    public static final String PAIMON_ACTION_JAR_FILENAME = PAIMON_ACTION_JAR_RESOURCE + "-" + PAIMON_ACTION_JAR_VERSION + ".jar";
    public static final String PAIMON_ACTION_JAR_OBJECT_KEY = "flink-jars/system/" + PAIMON_ACTION_JAR_FILENAME;

    private BuiltinResourceNames() {
    }
}
