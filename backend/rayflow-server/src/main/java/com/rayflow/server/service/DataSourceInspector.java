package com.rayflow.server.service;

import com.mongodb.ConnectionString;
import com.mongodb.MongoClientSettings;
import com.mongodb.MongoCredential;
import com.mongodb.MongoSecurityException;
import com.mongodb.MongoTimeoutException;
import com.mongodb.ServerAddress;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.DataSourceConnection;
import com.rayflow.server.model.enums.DataSourceEngine;
import com.rayflow.server.model.response.resource.DataSourceInspection.*;
import org.bson.Document;
import org.springframework.stereotype.Component;

import javax.net.ssl.SSLException;
import java.net.ConnectException;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URLEncoder;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLTimeoutException;
import java.sql.Statement;
import java.sql.Types;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.TimeUnit;

@Component
public class DataSourceInspector {

    private static final int TIMEOUT_SECONDS = 5;
    private static final int MAX_METADATA_ROWS = 1000;
    private static final int PREVIEW_LIMIT = 100;
    private static final int PREVIEW_VALUE_LENGTH = 512;
    private static final int PREVIEW_DOCUMENT_LENGTH = 4000;
    private static final Set<String> MONGO_OPTIONS = Set.of("replicaset", "directconnection", "authsource");

    public Check check(DataSourceConnection config, String password) {
        try {
            if (config.getEngine() == DataSourceEngine.MONGODB) {
                try (MongoClient client = mongo(config, password)) {
                    String database = defaultValue(config.getDatabaseName(), "admin");
                    client.getDatabase(database).runCommand(new Document("ping", 1));
                    client.getDatabase(database).listCollectionNames().first();
                }
            } else {
                try (Connection connection = jdbc(config, password);
                     var statement = connection.createStatement()) {
                    statement.setQueryTimeout(TIMEOUT_SECONDS);
                    statement.execute("SELECT 1");
                }
            }
            return new Check(true, "OK", "连接成功", LocalDateTime.now());
        } catch (Exception failure) {
            return failed(failure);
        }
    }

    public List<Namespace> namespaces(DataSourceConnection config, String password) throws Exception {
        if (config.getEngine() == DataSourceEngine.MONGODB) {
            try (MongoClient client = mongo(config, password)) {
                return readMongoNames(client).stream().map(name -> new Namespace(name, null)).toList();
            }
        }
        try (Connection connection = jdbc(config, password)) {
            if (config.getEngine() == DataSourceEngine.DORIS) {
                List<Namespace> rows = new ArrayList<>();
                for (String catalog : queryNames(connection, "SHOW CATALOGS", "CatalogName")) {
                    for (String database : queryNames(connection, "SHOW DATABASES FROM " + identifier(catalog), null)) {
                        rows.add(new Namespace(catalog, database));
                        if (rows.size() == MAX_METADATA_ROWS) return rows;
                    }
                }
                return rows;
            }
            boolean mysql = config.getEngine() == DataSourceEngine.MYSQL;
            try (ResultSet result = mysql ? connection.getMetaData().getCatalogs() : connection.getMetaData().getSchemas()) {
                return read(result, row -> mysql ? new Namespace(row.getString(1), null)
                        : new Namespace(connection.getCatalog(), row.getString(1)));
            }
        }
    }

    public List<ObjectName> objects(DataSourceConnection config, String password, String catalog, String schema) throws Exception {
        if (config.getEngine() == DataSourceEngine.MONGODB) {
            try (MongoClient client = mongo(config, password);
                 var cursor = client.getDatabase(catalog).listCollections().iterator()) {
                List<ObjectName> objects = new ArrayList<>();
                while (objects.size() < MAX_METADATA_ROWS && cursor.hasNext()) {
                    Document entry = cursor.next();
                    objects.add(new ObjectName(entry.getString("name"), entry.getString("type")));
                }
                return objects;
            }
        }
        try (Connection connection = jdbc(config, password)) {
            if (config.getEngine() == DataSourceEngine.DORIS) {
                try (var statement = connection.createStatement()) {
                    statement.setQueryTimeout(TIMEOUT_SECONDS);
                    try (ResultSet rows = statement.executeQuery("SHOW FULL TABLES FROM " + qualified(catalog, schema))) {
                        return read(rows, row -> new ObjectName(row.getString(1), row.getString(2)));
                    }
                }
            }
            var metadata = connection.getMetaData();
            try (ResultSet rows = metadata.getTables(catalog, escapePattern(schema, metadata.getSearchStringEscape()), "%",
                    new String[]{"TABLE", "BASE TABLE", "VIEW", "MATERIALIZED VIEW", "FOREIGN TABLE"})) {
                return read(rows, row -> new ObjectName(row.getString("TABLE_NAME"), row.getString("TABLE_TYPE")));
            }
        }
    }

    public ObjectDetails details(DataSourceConnection config, String password, String catalog, String schema, String object) throws Exception {
        if (config.getEngine() == DataSourceEngine.MONGODB) {
            try (MongoClient client = mongo(config, password);
                 var cursor = client.getDatabase(catalog).getCollection(object).listIndexes().iterator()) {
                List<String> indexes = new ArrayList<>();
                while (indexes.size() < MAX_METADATA_ROWS && cursor.hasNext()) indexes.add(cursor.next().getString("name"));
                return new ObjectDetails(List.of(), indexes);
            }
        }
        try (Connection connection = jdbc(config, password)) {
            if (config.getEngine() == DataSourceEngine.DORIS) {
                try (var statement = connection.createStatement()) {
                    statement.setQueryTimeout(TIMEOUT_SECONDS);
                    String table = qualifiedObject(DataSourceEngine.DORIS, null, catalog, schema, object);
                    List<Field> fields;
                    try (ResultSet rows = statement.executeQuery("DESC " + table)) {
                        fields = read(rows, row -> new Field(row.getString(1), row.getString(2),
                                "YES".equalsIgnoreCase(row.getString(3))));
                    }
                    return new ObjectDetails(fields, "internal".equals(catalog)
                            ? dorisIndexes(statement, schema, object) : List.of());
                }
            }
            var metadata = connection.getMetaData();
            String escape = metadata.getSearchStringEscape();
            List<Field> fields;
            try (ResultSet rows = metadata.getColumns(catalog, escapePattern(schema, escape), escapePattern(object, escape), "%")) {
                fields = read(rows, row -> new Field(row.getString("COLUMN_NAME"), row.getString("TYPE_NAME"),
                        switch (row.getInt("NULLABLE")) {
                            case DatabaseMetaData.columnNullable -> true;
                            case DatabaseMetaData.columnNoNulls -> false;
                            default -> null;
                        }));
            }
            if (fields.isEmpty()) return new ObjectDetails(fields, List.of());
            try (ResultSet rows = metadata.getIndexInfo(catalog, schema, object, false, true)) {
                return new ObjectDetails(fields, indexNames(rows, "INDEX_NAME"));
            } catch (SQLException unavailable) {
                return new ObjectDetails(fields, null);
            }
        }
    }

    private static List<String> dorisIndexes(Statement statement, String schema, String object) {
        try {
            statement.execute("SWITCH `internal`");
            try (ResultSet result = statement.executeQuery("SHOW INDEX FROM " + qualified(schema, object))) {
                return indexNames(result, "Key_name");
            }
        } catch (SQLException unavailable) {
            return null;
        }
    }

    private static List<String> indexNames(ResultSet rows, String column) throws SQLException {
        return read(rows, row -> row.getString(column)).stream().filter(Objects::nonNull).distinct().toList();
    }

    public ObjectPreview preview(DataSourceConnection config, String password, String catalog, String schema, String object)
            throws Exception {
        if (config.getEngine() == DataSourceEngine.MONGODB) {
            try (MongoClient client = mongo(config, password);
                 var cursor = client.getDatabase(catalog).getCollection(object).find().limit(PREVIEW_LIMIT)
                         .maxTime(TIMEOUT_SECONDS, TimeUnit.SECONDS).iterator()) {
                List<String> documents = new ArrayList<>();
                while (cursor.hasNext()) documents.add(truncate(cursor.next().toJson(), PREVIEW_DOCUMENT_LENGTH));
                return new ObjectPreview(List.of(), List.of(), documents, false);
            }
        }
        try (Connection connection = jdbc(config, password); var statement = connection.createStatement()) {
            DataSourceEngine engine = config.getEngine();
            String table = qualifiedObject(engine, connection.getCatalog(), catalog, schema, object);
            if (engine == DataSourceEngine.POSTGRESQL) {
                connection.setReadOnly(true);
                connection.setAutoCommit(false);
            }
            statement.setQueryTimeout(TIMEOUT_SECONDS);
            String sql = engine == DataSourceEngine.SQLSERVER
                    ? "SELECT TOP (" + PREVIEW_LIMIT + ") * FROM " + table
                    : "SELECT * FROM " + table + " LIMIT " + PREVIEW_LIMIT;
            try (ResultSet result = statement.executeQuery(sql)) {
                var metadata = result.getMetaData();
                List<String> columns = new ArrayList<>();
                int columnCount = Math.min(metadata.getColumnCount(), PREVIEW_LIMIT);
                boolean[] binary = new boolean[columnCount];
                for (int column = 1; column <= columnCount; column++) {
                    columns.add(metadata.getColumnLabel(column));
                    binary[column - 1] = switch (metadata.getColumnType(column)) {
                        case Types.BINARY, Types.VARBINARY, Types.LONGVARBINARY, Types.BLOB -> true;
                        default -> false;
                    };
                }
                List<Map<String, String>> rows = new ArrayList<>();
                while (result.next() && rows.size() < PREVIEW_LIMIT) {
                    Map<String, String> row = new LinkedHashMap<>();
                    for (int column = 1; column <= columnCount; column++) {
                        String value;
                        if (binary[column - 1]) {
                            try (var stream = result.getBinaryStream(column)) {
                                value = stream == null ? null : "[二进制数据]";
                            }
                        } else {
                            value = truncate(result.getString(column), PREVIEW_VALUE_LENGTH);
                        }
                        row.put(columns.get(column - 1), value);
                    }
                    rows.add(row);
                }
                return new ObjectPreview(columns, rows, List.of(), metadata.getColumnCount() > columnCount);
            }
        }
    }

    public ObjectDefinition definition(DataSourceConnection config, String password, String catalog, String schema, String object)
            throws Exception {
        DataSourceEngine engine = config.getEngine();
        if (engine == DataSourceEngine.MONGODB) return new ObjectDefinition(null);
        try (Connection connection = jdbc(config, password)) {
            String table = qualifiedObject(engine, connection.getCatalog(), catalog, schema, object);
            if (engine == DataSourceEngine.POSTGRESQL || engine == DataSourceEngine.SQLSERVER) {
                String sql = engine == DataSourceEngine.POSTGRESQL
                        ? "SELECT pg_catalog.pg_get_viewdef(pg_catalog.to_regclass(?), true)"
                        : "SELECT OBJECT_DEFINITION(OBJECT_ID(?))";
                try (var statement = connection.prepareStatement(sql)) {
                    statement.setQueryTimeout(TIMEOUT_SECONDS);
                    statement.setString(1, table);
                    try (ResultSet result = statement.executeQuery()) {
                        return new ObjectDefinition(result.next() ? result.getString(1) : null);
                    }
                }
            }
            try (var statement = connection.createStatement()) {
                statement.setQueryTimeout(TIMEOUT_SECONDS);
                try (ResultSet result = statement.executeQuery("SHOW CREATE TABLE " + table)) {
                    return new ObjectDefinition(result.next() ? result.getString(2) : null);
                } catch (SQLException tableError) {
                    if (engine != DataSourceEngine.DORIS) throw tableError;
                    try (ResultSet result = statement.executeQuery("SHOW CREATE VIEW " + table)) {
                        return new ObjectDefinition(result.next() ? result.getString(2) : null);
                    }
                }
            }
        }
    }

    private static String qualifiedObject(DataSourceEngine engine, String currentCatalog, String catalog, String schema, String object) {
        return switch (engine) {
            case MYSQL -> qualified(catalog, object);
            case DORIS -> qualified(catalog, schema) + "." + identifier(object);
            case POSTGRESQL, SQLSERVER -> {
                if (!Objects.equals(currentCatalog, catalog)) throw new IllegalArgumentException("Unexpected catalog");
                yield engine == DataSourceEngine.POSTGRESQL
                        ? quoteIdentifier(schema, "\"", "\"") + "." + quoteIdentifier(object, "\"", "\"")
                        : quoteIdentifier(schema, "[", "]") + "." + quoteIdentifier(object, "[", "]");
            }
            default -> throw new IllegalArgumentException("Unsupported object browser engine");
        };
    }

    private static String truncate(String value, int limit) {
        if (value == null || value.length() <= limit) return value;
        int end = Character.isSurrogatePair(value.charAt(limit - 1), value.charAt(limit)) ? limit - 1 : limit;
        return value.substring(0, end) + "…";
    }

    static Check failed(Exception exception) {
        for (Throwable error = exception; error != null; error = error.getCause()) {
            if (error instanceof UnknownHostException) return failure("DNS", "无法解析数据源主机");
            if (error instanceof SSLException) return failure("TLS", "TLS 握手或证书校验失败");
            if (error instanceof MongoSecurityException) return failure("AUTH", "认证失败，请检查账号、密码和认证库");
            if (error instanceof com.mongodb.MongoCommandException command && command.getErrorCode() == 13) {
                return failure("ACCESS", "账号无权访问目标数据库或元数据");
            }
            if (error instanceof SQLException sql && sql.getSQLState() != null) {
                String state = sql.getSQLState();
                if (state.startsWith("28")) return failure("AUTH", "认证失败，请检查账号和密码");
                if (state.equals("42501") || state.startsWith("3D") || sql.getErrorCode() == 1044 || sql.getErrorCode() == 4060) {
                    return failure("ACCESS", "目标数据库不存在或账号无权访问");
                }
            }
            if (error instanceof SQLTimeoutException || error instanceof SocketTimeoutException) return failure("TIMEOUT", "连接或查询超时");
            if (error instanceof ConnectException || error instanceof BlockedAddress) return failure("NETWORK", "数据源地址不可达或不在可访问范围");
        }
        if (exception instanceof MongoTimeoutException) return failure("TIMEOUT", "连接 MongoDB 超时，请检查节点地址和网络");
        return failure("CONNECTION", "连接或读取元数据失败，请核对地址、数据库、TLS 和账号权限");
    }

    static boolean usesMongoUri(String address) {
        return address.startsWith("mongodb://") || address.startsWith("mongodb+srv://");
    }

    static ConnectionString parseMongoUri(String address) {
        try {
            if (address.indexOf('@') >= 0) throw new IllegalArgumentException();
            int query = address.indexOf('?');
            if (query >= 0) {
                for (String pair : address.substring(query + 1).split("[&;]")) {
                    if (!MONGO_OPTIONS.contains(pair.split("=", 2)[0].toLowerCase(java.util.Locale.ROOT))) {
                        throw new IllegalArgumentException();
                    }
                }
            }
            return new ConnectionString(address);
        } catch (IllegalArgumentException invalid) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "MongoDB URI 无效。请单独填写凭据和 TLS，可在 URI 中设置 replicaSet、directConnection 和 authSource");
        }
    }

    private static Connection jdbc(DataSourceConnection config, String password) throws Exception {
        return jdbc(config, password, 5000);
    }

    static Connection jdbc(DataSourceConnection config, String password, int socketTimeoutMillis) throws Exception {
        requireNetworkHost(config.getAddress());
        String address = config.getAddress() + ":" + config.getPort();
        String databaseName = config.getDatabaseName();
        if (config.getEngine() == DataSourceEngine.DORIS && config.getNamespaceName() != null && databaseName != null) {
            databaseName = config.getNamespaceName() + "." + databaseName;
        }
        String database = databaseName == null ? "" : URLEncoder.encode(databaseName, StandardCharsets.UTF_8).replace("+", "%20");
        Properties properties = new Properties();
        properties.setProperty("user", defaultValue(config.getUsername(), ""));
        properties.setProperty("password", defaultValue(password, ""));
        String url = switch (config.getEngine()) {
            case MYSQL, STARROCKS, DORIS -> {
                properties.setProperty("connectTimeout", "5000");
                properties.setProperty("socketTimeout", Integer.toString(socketTimeoutMillis));
                properties.setProperty("sslMode", config.isTls() ? "VERIFY_IDENTITY" : "DISABLED");
                if (!config.isTls()) properties.setProperty("allowPublicKeyRetrieval", "true");
                yield "jdbc:mysql://" + address + "/" + database;
            }
            case POSTGRESQL -> {
                properties.setProperty("connectTimeout", "5");
                properties.setProperty("socketTimeout", Long.toString((socketTimeoutMillis + 999L) / 1000));
                properties.setProperty("sslmode", config.isTls() ? "verify-full" : "disable");
                yield "jdbc:postgresql://" + address + "/" + database;
            }
            case SQLSERVER -> {
                properties.setProperty("databaseName", config.getDatabaseName());
                properties.setProperty("loginTimeout", "5");
                properties.setProperty("socketTimeout", Integer.toString(socketTimeoutMillis));
                properties.setProperty("encrypt", Boolean.toString(config.isTls()));
                properties.setProperty("trustServerCertificate", "false");
                yield "jdbc:sqlserver://" + address;
            }
            case MONGODB -> throw new IllegalArgumentException("Not a JDBC data source");
        };
        return DriverManager.getConnection(url, properties);
    }

    private static MongoClient mongo(DataSourceConnection config, String password) throws Exception {
        var builder = MongoClientSettings.builder();
        String authSource = config.getNamespaceName();
        boolean srv = config.getAddress().startsWith("mongodb+srv://");
        if (usesMongoUri(config.getAddress())) {
            ConnectionString uri = parseMongoUri(config.getAddress());
            if (!srv) {
                for (String host : uri.getHosts()) requireNetworkHost(new ServerAddress(host).getHost());
            }
            builder.applyConnectionString(uri);
            authSource = defaultValue(authSource, mongoAuthSource(uri));
        } else {
            requireNetworkHost(config.getAddress());
            builder.applyToClusterSettings(settings -> settings.hosts(List.of(new ServerAddress(config.getAddress(), config.getPort()))));
        }
        if (config.getUsername() != null) {
            builder.credential(MongoCredential.createCredential(config.getUsername(), defaultValue(authSource, "admin"),
                    defaultValue(password, "").toCharArray()));
        }
        return MongoClients.create(builder
                .applyToClusterSettings(settings -> settings.serverSelectionTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS))
                .applyToSocketSettings(settings -> settings.connectTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS)
                        .readTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS))
                .applyToSslSettings(settings -> settings.enabled(config.isTls() || srv)).build());
    }

    private static String mongoAuthSource(ConnectionString uri) {
        String[] parts = uri.getConnectionString().split("\\?", 2);
        if (parts.length == 1) return uri.getDatabase();
        return java.util.Arrays.stream(parts[1].split("[&;]"))
                .filter(value -> value.regionMatches(true, 0, "authSource=", 0, 11))
                .map(value -> java.net.URLDecoder.decode(value.substring(11), StandardCharsets.UTF_8))
                .findFirst().orElse(uri.getDatabase());
    }

    private static List<String> readMongoNames(MongoClient client) {
        Document response = client.getDatabase("admin").runCommand(new Document("listDatabases", 1)
                .append("nameOnly", true).append("authorizedDatabases", true));
        return response.getList("databases", Document.class, List.of()).stream()
                .map(entry -> entry.getString("name")).limit(MAX_METADATA_ROWS).toList();
    }

    private static void requireNetworkHost(String host) throws Exception {
        for (InetAddress address : InetAddress.getAllByName(host)) {
            if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress() || address.isMulticastAddress()) {
                throw new BlockedAddress();
            }
        }
    }

    private static List<String> queryNames(Connection connection, String sql, String column) throws SQLException {
        try (var statement = connection.createStatement()) {
            statement.setQueryTimeout(TIMEOUT_SECONDS);
            try (ResultSet result = statement.executeQuery(sql)) {
                return read(result, row -> column == null ? row.getString(1) : row.getString(column));
            }
        }
    }

    private static String qualified(String catalog, String schema) {
        return identifier(catalog) + "." + identifier(schema);
    }

    private static String identifier(String name) {
        return quoteIdentifier(name, "`", "`");
    }

    private static String quoteIdentifier(String name, String open, String close) {
        if (name == null || name.isBlank() || name.length() > 128 || name.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Invalid identifier");
        }
        return open + name.replace(close, close + close) + close;
    }

    private static String escapePattern(String value, String escape) {
        return value == null ? null : value.replace(escape, escape + escape).replace("%", escape + "%").replace("_", escape + "_");
    }

    private static String defaultValue(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value;
    }

    private static Check failure(String code, String message) {
        return new Check(false, code, message, LocalDateTime.now());
    }

    private static <T> List<T> read(ResultSet result, RowReader<T> reader) throws SQLException {
        List<T> rows = new ArrayList<>();
        while (rows.size() < MAX_METADATA_ROWS && result.next()) rows.add(reader.read(result));
        return rows;
    }

    @FunctionalInterface
    private interface RowReader<T> {
        T read(ResultSet row) throws SQLException;
    }

    private static class BlockedAddress extends Exception {
    }
}
