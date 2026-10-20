package com.rayflow.server.model.constants;

import java.io.IOException;
import java.io.InputStream;
import java.util.Properties;

public final class BuiltinResourceNames {

    private static final Properties RUNTIME_MANIFEST = loadRuntimeManifest();
    public static final String SYSTEM_JAR_OBJECT_PREFIX = "flink-jars/system/";

    public static final String DEFAULT_TENANT_SLUG = "default";
    public static final String FLINK_RUNTIME = "内置";
    public static final String PAIMON_CATALOG = "rayflow-paimon";
    public static final String PAIMON_CATALOG_VARIABLE = "rayflow-paimon-catalog";
    public static final String LAKEHOUSE_WAREHOUSE_PREFIX = "lakehouse";
    public static final String IN_APP_NOTIFICATION_CHANNEL = "站内通知";
    public static final String FLINK_VERSION = manifest("flink.version");
    public static final String FLINK_LINE = manifest("flink.line");
    public static final String PAIMON_ACTION_JAR_RESOURCE = "paimon-flink-action";
    public static final String PAIMON_ACTION_JAR_VERSION = manifest("paimon.version");
    public static final String PAIMON_ACTION_JAR_FILENAME = PAIMON_ACTION_JAR_RESOURCE + "-" + PAIMON_ACTION_JAR_VERSION + ".jar";
    public static final String PAIMON_ACTION_JAR_OBJECT_KEY = SYSTEM_JAR_OBJECT_PREFIX + PAIMON_ACTION_JAR_FILENAME;
    public static final String PAIMON_FLINK_JAR_RESOURCE = "paimon-flink";
    public static final String PAIMON_FLINK_JAR_VERSION = manifest("paimon.version");
    public static final String PAIMON_FLINK_JAR_FILENAME = PAIMON_FLINK_JAR_RESOURCE + "-" + FLINK_LINE + "-" + PAIMON_FLINK_JAR_VERSION + ".jar";
    public static final String PAIMON_S3_JAR_RESOURCE = "paimon-s3";
    public static final String PAIMON_S3_JAR_VERSION = manifest("paimon.version");
    public static final String PAIMON_S3_JAR_FILENAME = PAIMON_S3_JAR_RESOURCE + "-" + PAIMON_S3_JAR_VERSION + ".jar";
    public static final String PAIMON_FLINK_CDC_JAR_RESOURCE = "paimon-flink-cdc";
    public static final String PAIMON_FLINK_CDC_JAR_VERSION = manifest("paimon.version");
    public static final String PAIMON_FLINK_CDC_JAR_FILENAME = PAIMON_FLINK_CDC_JAR_RESOURCE + "-" + PAIMON_FLINK_CDC_JAR_VERSION + ".jar";
    public static final String MYSQL_CDC_JAR_RESOURCE = "flink-sql-connector-mysql-cdc";
    public static final String POSTGRES_CDC_JAR_RESOURCE = "flink-sql-connector-postgres-cdc";
    public static final String MONGODB_CDC_JAR_RESOURCE = "flink-sql-connector-mongodb-cdc";
    public static final String SQLSERVER_CDC_JAR_RESOURCE = "flink-sql-connector-sqlserver-cdc";
    public static final String FLINK_CDC_JAR_VERSION = manifest("flink-cdc.version");
    public static final String KAFKA_CONNECTOR_JAR_RESOURCE = "flink-sql-connector-kafka";
    public static final String KAFKA_CONNECTOR_JAR_VERSION = manifest("flink-kafka.version");
    public static final String MYSQL_DRIVER_JAR_RESOURCE = "mysql-connector-java";
    public static final String MYSQL_DRIVER_JAR_VERSION = manifest("mysql-driver.version");
    public static final String FLINK_HADOOP_JAR_RESOURCE = "flink-shaded-hadoop-2-uber";
    public static final String FLINK_HADOOP_JAR_VERSION = manifest("flink-hadoop-shaded.version");
    public static final String FLINK_WORD_COUNT_JAR_RESOURCE = "flink-word-count";
    public static final String FLINK_WORD_COUNT_JAR_VERSION = FLINK_VERSION;
    public static final String FLINK_WORD_COUNT_JAR_FILENAME = FLINK_WORD_COUNT_JAR_RESOURCE + "-" + FLINK_WORD_COUNT_JAR_VERSION + ".jar";
    public static final String FLINK_WORD_COUNT_JAR_OBJECT_KEY = SYSTEM_JAR_OBJECT_PREFIX + FLINK_WORD_COUNT_JAR_FILENAME;
    public static final String FLINK_LEARNING_UDF_RESOURCE = "flink-learning-udf";
    public static final String FLINK_LEARNING_UDF_VERSION = FLINK_VERSION;
    public static final String FLINK_LEARNING_UDF_FILENAME = FLINK_LEARNING_UDF_RESOURCE + "-" + FLINK_LEARNING_UDF_VERSION + "-multi-mode.jar";
    public static final String FLINK_LEARNING_UDF_OBJECT_KEY = SYSTEM_JAR_OBJECT_PREFIX + FLINK_LEARNING_UDF_FILENAME;

    public static String versionedJarFilename(String resourceName, String resourceVersion) {
        return resourceName + "-" + resourceVersion + ".jar";
    }

    public static String systemJarObjectKey(String filename) {
        return SYSTEM_JAR_OBJECT_PREFIX + filename;
    }

    private BuiltinResourceNames() {
    }

    private static Properties loadRuntimeManifest() {
        Properties properties = new Properties();
        try (InputStream input = BuiltinResourceNames.class.getClassLoader()
                .getResourceAsStream("flink-runtime-manifest.properties")) {
            if (input == null) {
                throw new IllegalStateException("Missing flink-runtime-manifest.properties");
            }
            properties.load(input);
            return properties;
        } catch (IOException exception) {
            throw new IllegalStateException("Failed to load flink-runtime-manifest.properties", exception);
        }
    }

    private static String manifest(String key) {
        String value = RUNTIME_MANIFEST.getProperty(key);
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("Missing runtime manifest key: " + key);
        }
        return value.trim();
    }
}
